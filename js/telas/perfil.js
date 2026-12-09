// Tela Meu perfil (todo usuário logado): nome, e-mail de login e senha da própria conta.
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

let perfilEu = null;          // { nome, papel } da pessoa logada
let perfilEmailAtual = "";    // e-mail de login confirmado (vem do Auth)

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

// Conta no Auth do Supabase: GET lê, PUT altera e-mail e/ou senha
async function chamarUsuarioAuth(metodo, corpo) {
  await garantirSessao();
  const resp = await fetch(CFG.SUPABASE_URL + "/auth/v1/user", {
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
  $("perfil-ver-senha").checked = false;
  alternarVerSenhas();
  statusPerfil("dados", "");
  statusPerfil("senha", "");
}

async function carregarPerfil() {
  statusPerfil("dados", "");
  statusPerfil("senha", "");
  if (perfilEu) $("perfil-nome").value = perfilEu.nome;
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

async function aoSalvarDadosPerfil(ev) {
  ev.preventDefault();
  const nome = $("perfil-nome").value.trim().replace(/\s+/g, " ");
  const email = $("perfil-email").value.trim().toLowerCase();
  if (nome.length < 2) return statusPerfil("dados", "Informe um nome com pelo menos 2 letras.", true);
  const mudouNome = !perfilEu || nome !== perfilEu.nome;
  const mudouEmail = email !== "" && email !== perfilEmailAtual.toLowerCase();
  if (!mudouNome && !mudouEmail) return statusPerfil("dados", "Nada para salvar: os dados são os mesmos de agora.");
  const btn = $("btn-perfil-dados");
  btn.disabled = true;
  statusPerfil("dados", "Salvando…");
  const feito = [];
  try {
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
      feito.push("Enviamos um link de confirmação para " + email + ". O login só muda depois de você abrir esse link.");
    }
    statusPerfil("dados", feito.join(" "));
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    const msg = e.message === "falta-migracao"
      ? "A troca de nome ainda não foi ativada no banco (falta rodar a migração 046). Fale com o administrador."
      : MSG_SEM_SERVIDOR_PERFIL;
    statusPerfil("dados", feito.concat(msg).join(" "), true);
  } finally {
    btn.disabled = false;
  }
}

async function aoAlterarSenhaPerfil(ev) {
  ev.preventDefault();
  const atual = $("perfil-senha-atual").value;
  const nova = $("perfil-senha-nova").value;
  const confirma = $("perfil-senha-confirma").value;
  if (nova.length < 10) return statusPerfil("senha", "A nova senha precisa ter pelo menos 10 caracteres.", true);
  if (nova !== confirma) return statusPerfil("senha", "A confirmação não é igual à nova senha.", true);
  if (nova === atual) return statusPerfil("senha", "A nova senha precisa ser diferente da atual.", true);
  const btn = $("btn-perfil-senha");
  btn.disabled = true;
  statusPerfil("senha", "Conferindo a senha atual…");
  try {
    // Confirma que quem está na tela sabe a senha atual (sessão esquecida aberta não basta para trocá-la)
    try {
      guardarTokens(await chamarAuth("password", { email: perfilEmailAtual, password: atual }));
    } catch (_) {
      return statusPerfil("senha", "A senha atual está incorreta.", true);
    }
    statusPerfil("senha", "Salvando…");
    const r = await chamarUsuarioAuth("PUT", { password: nova });
    if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
    if (r.status === 422) {
      const codigo = r.dados && (r.dados.error_code || r.dados.code);
      return statusPerfil("senha", codigo === "same_password"
        ? "A nova senha precisa ser diferente da atual."
        : "O servidor recusou essa senha (fraca ou já vazada). Escolha outra.", true);
    }
    if (r.status !== 200) return statusPerfil("senha", "Não foi possível alterar a senha. Tente de novo.", true);
    limparSenhasPerfil();
    statusPerfil("senha", "Senha alterada. Use a nova senha no próximo login.");
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    statusPerfil("senha", MSG_SEM_SERVIDOR_PERFIL, true);
  } finally {
    btn.disabled = false;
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
}
