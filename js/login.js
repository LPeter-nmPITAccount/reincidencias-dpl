// Entrada: telas de login, sair, quem sou eu (permissões) e abertura do painel.
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

function mostrar(qual) {
  for (const id of ["tela-login", "tela-sem-permissao", "tela-painel"]) $(id).hidden = id !== qual;
  if (qual === "tela-login") montarCaptcha("captcha-login");   // o contêiner precisa estar visível
}

function sair(mensagem) {
  sessao = null;
  linhas = [];
  salvarSessao();
  fecharEnvio();
  fecharEstrutura();
  limparPessoas();
  limparPerfil();
  fecharMfa();
  fecharMenuUsuario();
  if (temporizador) { clearInterval(temporizador); temporizador = null; }
  $("senha").value = "";
  mostrarErroLogin(mensagem || "");
  mostrar("tela-login");
  ehAdmin = false;
  podeRespostas = false;
  limparRespostas();
  document.title = "Reincidências DPL";
  if (!mensagem) history.replaceState(null, "", location.pathname + location.search);
}

function mostrarErroLogin(texto) {
  const el = $("erro-login");
  el.textContent = texto;
  el.hidden = !texto;
}

async function aoEnviarLogin(ev) {
  ev.preventDefault();
  const btn = $("btn-entrar");
  mostrarErroLogin("");
  const cap = corpoCaptcha("captcha-login");
  if (cap === null) return mostrarErroLogin(MSG_CAPTCHA_PENDENTE);
  btn.disabled = true;
  let d;
  try {
    d = await chamarAuth("password", Object.assign({ email: $("email").value.trim(), password: $("senha").value }, cap));
  } catch (e) {
    // Credencial errada: mensagem única, sem dizer se foi o e-mail ou a senha. Os outros casos têm motivo próprio.
    const limite = e.message === "auth" && (e.status === 429 || e.status >= 500);
    const captcha = e.message === "auth" && ehErroCaptcha(e.status, e.dados);
    mostrarErroLogin(e.message === "rede" ? MSG_SEM_REDE : captcha ? MSG_CAPTCHA_FALHOU : limite ? textoErroAuth(e.status, e.dados) : "E-mail ou senha incorretos.");
    sessao = null;
    salvarSessao();
    btn.disabled = false;
    return;
  }
  try {
    guardarTokens(d);
    $("senha").value = "";
    await iniciarPainel();
  } catch (e) {
    // A senha estava certa; o problema foi depois (permissões, servidor). Não dizer "senha incorreta".
    mostrarErroLogin(e && e.message === "sem-sessao"
      ? "Sua sessão expirou. Entre novamente."
      : "Você entrou, mas não foi possível abrir o painel agora. Tente de novo em instantes. [" + (e && e.message ? e.message : "erro") + "]");
    sessao = null;
    salvarSessao();
  } finally {
    btn.disabled = false;
  }
}

async function carregarEu() {
  const filtro = "&auth_user_id=eq." + encodeURIComponent(sessao.user_id);
  const papeis = "papeis(nome,ve_painel,pode_subir_arquivo)";
  let r;
  try {
    r = await consultar("/rest/v1/pessoas?select=nome,nome_exibicao,ativo," + papeis + filtro);
  } catch (e) {
    // Migração 047 ainda não aplicada: a coluna nome_exibicao não existe. Entra sem ela em vez de travar o login.
    if (e.message !== "http-400") throw e;
    r = await consultar("/rest/v1/pessoas?select=nome,ativo," + papeis + filtro);
  }
  return r && r[0] ? r[0] : null;
}

async function iniciarPainel() {
  let eu = null;
  try {
    eu = await carregarEu();
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    throw e;
  }
  const papel = eu && (Array.isArray(eu.papeis) ? eu.papeis[0] : eu.papeis);
  if (!eu || !eu.ativo || !papel || !papel.ve_painel) {
    $("msg-sem-permissao").textContent = "Sua conta não tem acesso ao painel. Fale com o administrador.";
    mostrar("tela-sem-permissao");
    return;
  }
  // Administrador só entra no painel com a segunda etapa feita (aal2); o servidor recusa o resto de qualquer jeito
  if (papel.pode_subir_arquivo && aalDaSessao() !== "aal2") return exigirMfa();
  perfilEu = { nome: eu.nome_exibicao || eu.nome, papel: papel.nome };
  mostrarUsuarioNoTopo();
  ehAdmin = !!papel.pode_subir_arquivo;
  $("f-inativas-rotulo").hidden = !ehAdmin;   // só o administrador consulta as OEs encerradas no Único
  // Coordenador, gerente e supervisor também veem a aba Respostas (o supervisor, só das equipes dele)
  podeRespostas = ehAdmin || PAPEIS_RESPOSTAS.includes(papel.nome);
  const menuVisivel = ehAdmin || podeRespostas;
  for (const g of document.querySelectorAll("#abas .grupo")) g.dataset.oculto = !ehAdmin && g.dataset.grupo !== "operacao" ? "1" : "";
  filtrarMenu();
  $("lateral").hidden = !menuVisivel;
  $("tela-painel").classList.toggle("com-lateral", menuVisivel);   // com a lateral, nome, tema e Sair ficam no menu do rodapé
  $("mu-config").hidden = !ehAdmin;
  $("btn-menu").hidden = !menuVisivel;
  if (!menuVisivel) fecharMenu();
  mostrar("tela-painel");
  aplicarRota(false);
  await atualizar();
  if (temporizador) clearInterval(temporizador);
  temporizador = setInterval(() => {
    if (document.visibilityState === "visible") atualizar();
  }, 60000);
}

// "Bom dia, Pedin! 👋" (pela hora de Fortaleza)
function saudacao(nome) {
  const h = Number(new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Fortaleza", hour: "2-digit", hour12: false }).format(new Date())) % 24;
  const periodo = h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
  const primeiro = String(nome || "").trim().split(/\s+/)[0] || "";
  const bonito = primeiro ? primeiro.charAt(0).toUpperCase() + primeiro.slice(1).toLowerCase() : "";
  return periodo + (bonito ? ", " + bonito : "") + "! 👋";
}
//
