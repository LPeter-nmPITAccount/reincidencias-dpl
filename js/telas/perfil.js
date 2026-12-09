// Tela Meu perfil (todo usuário logado): nome, e-mail de login e senha da própria conta.
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

let perfilEu = null;          // { nome, papel } da pessoa logada
let perfilEmailAtual = "";    // e-mail de login confirmado (vem do Auth)
let perfilModoCodigo = false;     // "não lembro a senha atual": troca por código enviado ao e-mail
let perfilCodigoEnviado = false;
let perfilEsperaCodigo = null;

function mostrarUsuarioNoTopo() {
  if (!perfilEu) return;
  $("usuario").textContent = perfilEu.nome + " (" + perfilEu.papel + ")";
  $("saudacao").textContent = saudacao(perfilEu.nome);
  $("usu-nome").textContent = perfilEu.nome;
  $("usu-papel").textContent = perfilEu.papel;
  $("usu-avatar").textContent = iniciais(perfilEu.nome);
  $("btn-usuario").title = perfilEu.nome + " (" + perfilEu.papel + ")";
}

// "Maria da Silva" -> "MS" (primeira e última palavra)
function iniciais(nome) {
  const p = String(nome || "").trim().split(/\s+/).filter(Boolean);
  if (!p.length) return "?";
  const a = p[0].charAt(0), b = p.length > 1 ? p[p.length - 1].charAt(0) : "";
  return (a + b).toUpperCase();
}

function statusPerfil(bloco, texto, erro) {
  const p = $("perfil-" + bloco + "-status");
  p.textContent = texto || "";
  p.className = "envio-status" + (erro ? " erro" : "");
}

// Conta no Auth do Supabase: GET lê, PUT altera e-mail e/ou senha (outros caminhos: /reauthenticate, /logout)
async function chamarUsuarioAuth(metodo, corpo, caminho) {
  await garantirSessao();
  const resp = await fetch(CFG.SUPABASE_URL + "/auth/v1" + (caminho || "/user"), {
    method: metodo,
    headers: {
      apikey: CFG.SUPABASE_KEY,
      Authorization: "Bearer " + sessao.access_token,
      "Content-Type": "application/json",
    },
    body: corpo ? JSON.stringify(corpo) : undefined,
  });
  let dados = {};
  try { dados = await resp.json(); } catch (_) { /* resposta sem corpo */ }
  return { status: resp.status, dados };
}

function limparSenhasPerfil() {
  for (const id of ["perfil-senha-atual", "perfil-senha-nova", "perfil-senha-confirma"]) $(id).value = "";
}

function limparPerfil() {
  perfilEu = null;
  perfilEmailAtual = "";
  for (const id of ["perfil-nome", "perfil-email"]) $(id).value = "";
  limparSenhasPerfil();
  $("perfil-senha-email").value = "";
  $("perfil-codigo").value = "";
  $("perfil-campo-senha-email").hidden = true;
  pararEsperaCodigoPerfil();
  perfilCodigoEnviado = false;
  definirModoCodigo(false);
  $("perfil-ver-senha").checked = false;
  alternarVerSenhas();
  statusPerfil("dados", "");
  statusPerfil("senha", "");
  limparMfaPerfil();
}

async function carregarPerfil() {
  statusPerfil("dados", "");
  statusPerfil("senha", "");
  if (perfilEu) $("perfil-nome").value = perfilEu.nome;
  carregarMfaPerfil();
  try {
    const r = await chamarUsuarioAuth("GET");
    if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
    if (r.status !== 200) return statusPerfil("dados", "Não foi possível carregar o e-mail da conta.", true);
    perfilEmailAtual = r.dados.email || "";
    $("perfil-email").value = perfilEmailAtual;
    if (r.dados.new_email) {
      statusPerfil("dados", "Troca de e-mail pendente: falta confirmar o link enviado para " + r.dados.new_email + ".");
    }
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    statusPerfil("dados", MSG_SEM_SERVIDOR_PERFIL, true);
  }
}

const MSG_SEM_SERVIDOR_PERFIL = "Não foi possível falar com o servidor. Tente de novo.";

async function salvarNome(nome) {
  await garantirSessao();
  const resp = await fetch(CFG.SUPABASE_URL + "/rest/v1/rpc/atualizar_meu_nome", {
    method: "POST",
    headers: {
      apikey: CFG.SUPABASE_KEY,
      Authorization: "Bearer " + sessao.access_token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ p_nome: nome }),
  });
  if (resp.status === 401) throw new Error("sem-sessao");
  if (resp.status === 404) throw new Error("falta-migracao");
  if (!resp.ok) throw new Error("http-" + resp.status);
}

// Confere a senha atual no servidor. A sessão nova que volta é guardada só se a atual não tiver passado pela
// verificação em duas etapas: trocar uma sessão aal2 (senha + código) por uma só de senha derrubaria o administrador.
async function confirmarSenhaAtual(senha) {
  const d = await chamarAuth("password", { email: perfilEmailAtual, password: senha });
  if (aalDaSessao() !== "aal2") guardarTokens(d);
}

async function aoSalvarDadosPerfil(ev) {
  ev.preventDefault();
  const nome = $("perfil-nome").value.trim().replace(/\s+/g, " ");
  const email = $("perfil-email").value.trim().toLowerCase();
  if (nome.length < 2) return statusPerfil("dados", "Informe um nome com pelo menos 2 letras.", true);
  const mudouNome = !perfilEu || nome !== perfilEu.nome;
  const mudouEmail = email !== "" && email !== perfilEmailAtual.toLowerCase();
  if (!mudouNome && !mudouEmail) return statusPerfil("dados", "Nada para salvar: os dados são os mesmos de agora.");
  if (mudouEmail && !$("perfil-senha-email").value) return statusPerfil("dados", "Para trocar o e-mail, informe a sua senha atual.", true);
  const btn = $("btn-perfil-dados");
  btn.disabled = true;
  statusPerfil("dados", "Salvando…");
  const feito = [];
  try {
    if (mudouEmail) {
      // Confirma que quem está na tela sabe a senha: sessão deixada aberta não basta para trocar o e-mail
      try {
        await confirmarSenhaAtual($("perfil-senha-email").value);
      } catch (_) {
        return statusPerfil("dados", "A senha atual está incorreta.", true);
      }
    }
    if (mudouNome) {
      await salvarNome(nome);
      perfilEu = Object.assign({}, perfilEu, { nome });
      mostrarUsuarioNoTopo();
      feito.push("Nome atualizado.");
    }
    if (mudouEmail) {
      const r = await chamarUsuarioAuth("PUT", { email });
      if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
      if (r.status === 429) {
        statusPerfil("dados", feito.concat("Muitas tentativas de troca de e-mail. Aguarde alguns minutos e tente de novo.").join(" "), true);
        return;
      }
      if (r.status !== 200) {
        statusPerfil("dados", feito.concat("Não foi possível trocar o e-mail (ele pode já estar em uso ou ser inválido).").join(" "), true);
        return;
      }
      feito.push("Enviamos um e-mail de confirmação para " + email + ". O login só muda depois de você confirmar.");
      $("perfil-senha-email").value = "";
      $("perfil-campo-senha-email").hidden = true;
    }
    statusPerfil("dados", feito.join(" "));
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    const msg = e.message === "falta-migracao"
      ? "A troca de nome ainda não foi ativada no banco (falta rodar a migração 047). Fale com o administrador."
      : MSG_SEM_SERVIDOR_PERFIL;
    statusPerfil("dados", feito.concat(msg).join(" "), true);
  } finally {
    btn.disabled = false;
  }
}

async function aoAlterarSenhaPerfil(ev) {
  ev.preventDefault();
  const atual = $("perfil-senha-atual").value;
  const codigo = $("perfil-codigo").value.replace(/\s+/g, "");
  const nova = $("perfil-senha-nova").value;
  const confirma = $("perfil-senha-confirma").value;
  if (perfilModoCodigo) {
    if (!perfilCodigoEnviado) return statusPerfil("senha", "Peça o código por e-mail primeiro.", true);
    if (!/^[0-9]{6,10}$/.test(codigo)) return statusPerfil("senha", "Digite o código de números que veio no e-mail.", true);
  } else if (!atual) {
    return statusPerfil("senha", "Informe a senha atual (ou use \"Não lembro a senha atual\").", true);
  }
  if (nova.length < 10) return statusPerfil("senha", "A nova senha precisa ter pelo menos 10 caracteres.", true);
  if (nova !== confirma) return statusPerfil("senha", "A confirmação não é igual à nova senha.", true);
  if (!perfilModoCodigo && nova === atual) return statusPerfil("senha", "A nova senha precisa ser diferente da atual.", true);
  const btn = $("btn-perfil-senha");
  btn.disabled = true;
  try {
    if (!perfilModoCodigo) {
      statusPerfil("senha", "Conferindo a senha atual…");
      // Confirma que quem está na tela sabe a senha atual (sessão esquecida aberta não basta para trocá-la)
      try {
        await confirmarSenhaAtual(atual);
      } catch (_) {
        return statusPerfil("senha", "A senha atual está incorreta.", true);
      }
    }
    statusPerfil("senha", "Salvando…");
    const r = await chamarUsuarioAuth("PUT", perfilModoCodigo ? { password: nova, nonce: codigo } : { password: nova });
    if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
    if (r.status === 422 || r.status === 400) {
      const c = String((r.dados && (r.dados.error_code || r.dados.code)) || "");
      if (/reauth|nonce/.test(c)) return statusPerfil("senha", "Código inválido ou expirado. Peça um novo.", true);
      return statusPerfil("senha", c === "same_password"
        ? "A nova senha precisa ser diferente da atual."
        : "O servidor recusou essa senha (fraca ou já vazada). Escolha outra.", true);
    }
    if (r.status !== 200) return statusPerfil("senha", "Não foi possível alterar a senha. Tente de novo.", true);
    // Desconecta as outras sessões da conta (outros navegadores/aparelhos); esta continua
    let outras = true;
    try { outras = (await chamarUsuarioAuth("POST", null, "/logout?scope=others")).status < 300; } catch (_) { outras = false; }
    limparSenhasPerfil();
    $("perfil-codigo").value = "";
    perfilCodigoEnviado = false;
    definirModoCodigo(false);
    statusPerfil("senha", "Senha alterada. " + (outras ? "As outras sessões desta conta foram encerradas." : "Não consegui encerrar as outras sessões: saia e entre de novo para garantir."));
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    statusPerfil("senha", MSG_SEM_SERVIDOR_PERFIL, true);
  } finally {
    btn.disabled = false;
  }
}

// "Não lembro a senha atual": troca o campo da senha atual por um código enviado ao e-mail da conta
function definirModoCodigo(ligado) {
  perfilModoCodigo = ligado;
  $("perfil-campo-atual").hidden = ligado;
  $("perfil-campo-codigo").hidden = !ligado;
  $("perfil-senha-atual").required = !ligado;
  $("perfil-senha-atual").value = "";
  if (!ligado) pararEsperaCodigoPerfil();
}

function pararEsperaCodigoPerfil() {
  if (perfilEsperaCodigo) { clearInterval(perfilEsperaCodigo); perfilEsperaCodigo = null; }
  const b = $("btn-perfil-enviar-codigo");
  b.disabled = false;
  b.textContent = perfilCodigoEnviado ? "Enviar um novo código" : "Enviar código por e-mail";
}

async function aoEnviarCodigoPerfil() {
  const b = $("btn-perfil-enviar-codigo");
  b.disabled = true;
  statusPerfil("senha", "Enviando o código…");
  try {
    const r = await chamarUsuarioAuth("GET", null, "/reauthenticate");
    if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
    if (r.status === 429) { b.disabled = false; return statusPerfil("senha", "Aguarde um pouco antes de pedir outro código.", true); }
    if (r.status >= 300) { b.disabled = false; return statusPerfil("senha", "Não foi possível enviar o código agora. Tente de novo.", true); }
    perfilCodigoEnviado = true;
    statusPerfil("senha", "Enviamos um código para o e-mail da sua conta" + (perfilEmailAtual ? " (" + perfilEmailAtual + ")" : "") + ". Ele vale por poucos minutos.");
    $("perfil-codigo").focus();
    let falta = 60;
    b.textContent = "Enviar um novo código (" + falta + " s)";
    perfilEsperaCodigo = setInterval(() => {
      falta -= 1;
      if (falta <= 0) return pararEsperaCodigoPerfil();
      b.textContent = "Enviar um novo código (" + falta + " s)";
    }, 1000);
  } catch (e) {
    b.disabled = false;
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    statusPerfil("senha", MSG_SEM_SERVIDOR_PERFIL, true);
  }
}

function alternarVerSenhas() {
  const tipo = $("perfil-ver-senha").checked ? "text" : "password";
  for (const id of ["perfil-senha-atual", "perfil-senha-nova", "perfil-senha-confirma"]) $(id).type = tipo;
}

function ligarEventosPerfil() {
  $("perfil-dados").addEventListener("submit", aoSalvarDadosPerfil);
  $("perfil-senha").addEventListener("submit", aoAlterarSenhaPerfil);
  $("perfil-ver-senha").addEventListener("change", alternarVerSenhas);
  $("btn-perfil-esqueci").addEventListener("click", () => { statusPerfil("senha", ""); definirModoCodigo(true); });
  $("btn-perfil-lembrei").addEventListener("click", () => { statusPerfil("senha", ""); definirModoCodigo(false); });
  $("btn-perfil-enviar-codigo").addEventListener("click", aoEnviarCodigoPerfil);
  $("perfil-email").addEventListener("input", () => {
    const mudou = $("perfil-email").value.trim().toLowerCase() !== perfilEmailAtual.toLowerCase() && $("perfil-email").value.trim() !== "";
    $("perfil-campo-senha-email").hidden = !mudou;
  });
}
