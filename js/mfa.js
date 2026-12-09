// Verificação em duas etapas (aplicativo autenticador, TOTP) do administrador.
// O servidor é quem manda: sem o código, a sessão fica em aal1 e o banco/as funções recusam o que é de administrador
// (migração 048). Esta tela só conduz a pessoa: cadastrar o aplicativo (QR) ou digitar o código a cada login.
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

let mfaFatorId = null;        // fator em uso na tela de login (cadastro novo ou já existente)
let mfaPerfilFatorId = null;  // fator em cadastro no Meu perfil
let mfaRemoverId = null;      // primeiro clique em "Remover" guarda o id; o segundo confirma

// Só para a tela decidir o que mostrar; quem confere de verdade é o servidor.
function aalDaSessao() {
  try {
    const p = sessao.access_token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(p.padEnd(Math.ceil(p.length / 4) * 4, "="))).aal || "aal1";
  } catch (_) { return "aal1"; }
}

function erroAuth(r) { return Object.assign(new Error("auth"), { status: r.status, dados: r.dados }); }

// Texto para qualquer falha das etapas do MFA (servidor recusou, sem rede ou erro inesperado)
function textoErroMfa(e) {
  return textoErroDe(e) || (e && e.status ? textoErroAuth(e.status, e.dados) : "Não foi possível falar com o servidor. Tente de novo.");
}

async function mfaListar() {
  const r = await chamarUsuarioAuth("GET");
  if (r.status === 401) throw new Error("sem-sessao");
  if (r.status !== 200) throw new Error("http-" + r.status);
  return (r.dados.factors || []).filter((f) => f.factor_type === "totp");
}

// Cria o fator (ainda não verificado). Sobras de cadastros abandonados são apagadas antes.
async function mfaCadastrar() {
  for (const f of await mfaListar()) {
    if (f.status !== "verified") await chamarUsuarioAuth("DELETE", null, "/factors/" + f.id);
  }
  const nome = "Aparelho " + new Date().toLocaleDateString("pt-BR") + " " + Math.random().toString(36).slice(2, 6);
  const r = await chamarUsuarioAuth("POST", { factor_type: "totp", friendly_name: nome, issuer: "Reincidências DPL" }, "/factors");
  if (r.status >= 300 || !r.dados.id || !r.dados.totp) throw erroAuth(r);
  return { id: r.dados.id, qr: r.dados.totp.qr_code, segredo: r.dados.totp.secret };
}

// Desafio + verificação. Dá certo = a sessão nova (aal2) substitui a atual.
async function mfaConfirmar(id, codigo) {
  const c = await chamarUsuarioAuth("POST", {}, "/factors/" + id + "/challenge");
  if (c.status >= 300 || !c.dados.id) throw erroAuth(c);
  const v = await chamarUsuarioAuth("POST", { challenge_id: c.dados.id, code: codigo }, "/factors/" + id + "/verify");
  if (v.status >= 300 || !v.dados.access_token) throw erroAuth(v);
  guardarTokens(v.dados);
}

function mostrarQr(prefixo, dados) {
  // O Supabase devolve o QR como SVG em texto (ou, em outras versões, já como data:). Vira data: para a <img>
  // (a CSP libera img data:; SVG dentro de <img> não executa script).
  const qr = String(dados.qr || "");
  $(prefixo + "-qr").src = qr.startsWith("data:") ? qr : "data:image/svg+xml;charset=utf-8," + encodeURIComponent(qr);
  $(prefixo + "-segredo").textContent = dados.segredo;
}

function limparQr(prefixo) {
  $(prefixo + "-qr").removeAttribute("src");
  $(prefixo + "-segredo").textContent = "";
}

// ---------- Tela de login (administrador sem aal2) ----------

function statusMfa(texto) { $("mfa-status").textContent = texto || ""; }

async function exigirMfa() {
  mostrar("tela-login");
  $("form-login").hidden = true;
  $("form-recuperar").hidden = true;
  $("form-mfa").hidden = false;
  $("mfa-codigo").value = "";
  statusMfa("");
  try {
    const verificado = (await mfaListar()).find((f) => f.status === "verified");
    if (verificado) {
      mfaFatorId = verificado.id;
      $("mfa-cadastro").hidden = true;
      $("mfa-texto").textContent = "Abra o aplicativo autenticador no celular e digite o código de 6 números.";
    } else {
      const novo = await mfaCadastrar();
      mfaFatorId = novo.id;
      mostrarQr("mfa", novo);
      $("mfa-cadastro").hidden = false;
      $("mfa-texto").textContent = "Contas de administrador exigem uma segunda etapa. Leia o QR Code com um aplicativo autenticador (Google Authenticator, Microsoft Authenticator, Authy…) e digite o código que ele mostrar.";
    }
    $("mfa-codigo").focus();
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    sair("Não foi possível preparar a verificação em duas etapas. " + textoErroMfa(e));
  }
}

function fecharMfa() {
  mfaFatorId = null;
  $("form-mfa").hidden = true;
  $("form-login").hidden = false;
  $("mfa-codigo").value = "";
  limparQr("mfa");
  statusMfa("");
}

async function aoEnviarMfa(ev) {
  ev.preventDefault();
  const codigo = $("mfa-codigo").value.replace(/\s/g, "");
  if (!/^\d{6}$/.test(codigo)) return statusMfa("Digite os 6 números mostrados no aplicativo.");
  const btn = $("btn-mfa-confirmar");
  btn.disabled = true;
  statusMfa("Conferindo…");
  try {
    await mfaConfirmar(mfaFatorId, codigo);
  } catch (e) {
    btn.disabled = false;
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    $("mfa-codigo").value = "";
    return statusMfa(textoErroMfa(e));
  }
  btn.disabled = false;
  fecharMfa();
  try { await iniciarPainel(); } catch (_) { sair("Não foi possível abrir o painel. Entre novamente."); }
}

// ---------- Meu perfil (só administrador) ----------

function statusMfaPerfil(texto, erro) { statusPerfil("mfa", texto, erro); }

async function carregarMfaPerfil() {
  $("perfil-mfa").hidden = !ehAdmin;
  if (!ehAdmin) return;
  mfaRemoverId = null;
  try {
    const fatores = (await mfaListar()).filter((f) => f.status === "verified");
    const lista = $("perfil-mfa-lista");
    lista.replaceChildren();
    if (!fatores.length) lista.append(el("li", "muted", "Nenhum aparelho cadastrado. No próximo login o painel vai pedir o cadastro."));
    for (const f of fatores) {
      const li = el("li", "mfa-item");
      li.append(el("span", "", (f.friendly_name || "Aplicativo autenticador") + " · ativo"));
      const b = el("button", "secundario", "Remover");
      b.type = "button";
      b.addEventListener("click", () => removerFatorMfa(f.id, b));
      li.append(b);
      lista.append(li);
    }
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    statusMfaPerfil("Não foi possível carregar os aparelhos cadastrados.", true);
  }
}

async function removerFatorMfa(id, botao) {
  if (mfaRemoverId !== id) {
    mfaRemoverId = id;
    botao.textContent = "Clique de novo para confirmar";
    return;
  }
  mfaRemoverId = null;
  statusMfaPerfil("Removendo…");
  const r = await chamarUsuarioAuth("DELETE", null, "/factors/" + id);
  if (r.status >= 300) return statusMfaPerfil("Não foi possível remover. " + textoErroAuth(r.status, r.dados), true);
  statusMfaPerfil("Aparelho removido.");
  carregarMfaPerfil();
}

async function aoAdicionarAparelho() {
  statusMfaPerfil("Preparando…");
  try {
    const novo = await mfaCadastrar();
    mfaPerfilFatorId = novo.id;
    mostrarQr("perfil-mfa", novo);
    $("perfil-mfa-novo").hidden = false;
    $("perfil-mfa-codigo").value = "";
    $("perfil-mfa-codigo").focus();
    statusMfaPerfil("");
  } catch (e) {
    statusMfaPerfil("Não foi possível iniciar o cadastro. " + textoErroMfa(e), true);
  }
}

async function aoConfirmarAparelho(ev) {
  ev.preventDefault();
  const codigo = $("perfil-mfa-codigo").value.replace(/\s/g, "");
  if (!/^\d{6}$/.test(codigo)) return statusMfaPerfil("Digite os 6 números mostrados no aplicativo.", true);
  try {
    await mfaConfirmar(mfaPerfilFatorId, codigo);
  } catch (e) {
    return statusMfaPerfil(textoErroMfa(e), true);
  }
  cancelarCadastroMfaPerfil();
  statusMfaPerfil("Aparelho cadastrado.");
  carregarMfaPerfil();
}

function cancelarCadastroMfaPerfil() {
  mfaPerfilFatorId = null;
  $("perfil-mfa-novo").hidden = true;
  $("perfil-mfa-codigo").value = "";
  limparQr("perfil-mfa");
}

function limparMfaPerfil() {
  cancelarCadastroMfaPerfil();
  $("perfil-mfa").hidden = true;
  $("perfil-mfa-lista").replaceChildren();
  mfaRemoverId = null;
  statusMfaPerfil("");
}

function ligarEventosMfa() {
  $("form-mfa").addEventListener("submit", aoEnviarMfa);
  $("btn-mfa-sair").addEventListener("click", () => sair(""));
  $("btn-mfa-adicionar").addEventListener("click", aoAdicionarAparelho);
  $("perfil-mfa-novo").addEventListener("submit", aoConfirmarAparelho);
  $("btn-mfa-cancelar").addEventListener("click", () => { cancelarCadastroMfaPerfil(); statusMfaPerfil(""); });
}
