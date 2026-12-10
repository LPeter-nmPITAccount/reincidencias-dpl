// Recuperar senha na tela de login, por código de uso único enviado ao e-mail (sem link para clicar).
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

let recEmail = "";
let recEtapa = 1;
let recEspera = null;   // temporizador do "enviar novo código"

// Chamada ao Auth do Supabase sem sessão (a recuperação acontece antes do login)
async function authPublico(metodo, caminho, corpo, token) {
  const cab = { apikey: CFG.SUPABASE_KEY, "Content-Type": "application/json" };
  if (token) cab.Authorization = "Bearer " + token;
  const resp = await fetch(CFG.SUPABASE_URL + "/auth/v1" + caminho, { method: metodo, headers: cab, body: corpo ? JSON.stringify(corpo) : undefined });
  let dados = {};
  try { dados = await resp.json(); } catch (_) { /* resposta sem corpo */ }
  return { status: resp.status, dados };
}

function statusRec(texto, erro) {
  const p = $("rec-status");
  p.textContent = texto || "";
  p.className = "aviso" + (erro ? " erro" : "");
}

function mostrarAvisoLogin(texto) {
  const p = $("aviso-login");
  p.textContent = texto || "";
  p.hidden = !texto;
}

function pararEsperaRec() {
  if (recEspera) { clearInterval(recEspera); recEspera = null; }
}

// Depois de pedir o código, o "enviar novo código" só libera após 60 segundos (evita disparar e-mails sem parar)
function esperarParaReenviar() {
  pararEsperaRec();
  const b = $("btn-rec-reenviar");
  let falta = 60;
  b.hidden = false;
  b.disabled = true;
  const pinta = () => { b.textContent = falta > 0 ? "Enviar um novo código (" + falta + " s)" : "Enviar um novo código"; };
  pinta();
  recEspera = setInterval(() => {
    falta -= 1;
    pinta();
    if (falta <= 0) { pararEsperaRec(); b.disabled = false; }
  }, 1000);
}

function limparRecuperacao() {
  pararEsperaRec();
  recEmail = "";
  recEtapa = 1;
  for (const id of ["rec-codigo", "rec-nova", "rec-confirma"]) $(id).value = "";
  $("rec-etapa2").hidden = true;
  $("rec-email").readOnly = false;
  $("btn-rec-reenviar").hidden = true;
  $("btn-rec-enviar").textContent = "Enviar código";
  statusRec("");
}

function abrirRecuperacao() {
  limparRecuperacao();
  $("rec-email").value = $("email").value.trim();
  mostrarErroLogin("");
  mostrarAvisoLogin("");
  $("form-login").hidden = true;
  $("form-recuperar").hidden = false;
  montarCaptcha("captcha-rec");
  $("rec-email").focus();
}

function fecharRecuperacao(mensagem) {
  limparRecuperacao();
  $("form-recuperar").hidden = true;
  $("form-login").hidden = false;
  mostrarAvisoLogin(mensagem || "");
  $("senha").value = "";
  $("email").focus();
}

async function pedirCodigoRec() {
  const email = $("rec-email").value.trim().toLowerCase();
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return statusRec("Informe um e-mail válido.", true);
  const cap = corpoCaptcha("captcha-rec");
  if (cap === null) return statusRec(MSG_CAPTCHA_PENDENTE, true);
  const btn = $("btn-rec-enviar");
  btn.disabled = true;
  statusRec("Enviando…");
  try {
    const r = await authPublico("POST", "/recover", Object.assign({ email }, cap));
    if (captchaAtivo() && r.status >= 400 && r.status < 500 && r.status !== 429) return statusRec(MSG_CAPTCHA_FALHOU, true);
    if (r.status === 429) return statusRec("Aguarde um pouco antes de pedir outro código.", true);
    if (r.status >= 500 || r.status === 0) return statusRec("Não foi possível enviar agora. Tente de novo em instantes.", true);
    // Resposta igual exista o e-mail ou não: não revela quem tem cadastro
    recEmail = email;
    recEtapa = 2;
    $("rec-email").readOnly = true;
    $("rec-etapa2").hidden = false;
    btn.textContent = "Definir nova senha";
    esperarParaReenviar();
    statusRec("Se este e-mail estiver cadastrado, enviamos um código. Ele vale por poucos minutos.");
    $("rec-codigo").focus();
  } catch (_) {
    statusRec("Não foi possível falar com o servidor. Tente de novo.", true);
  } finally {
    btn.disabled = false;
  }
}

async function definirNovaSenhaRec() {
  const codigo = $("rec-codigo").value.replace(/\s+/g, "");
  const nova = $("rec-nova").value;
  const confirma = $("rec-confirma").value;
  if (!/^[0-9]{6,10}$/.test(codigo)) return statusRec("Digite o código de números que veio no e-mail.", true);
  if (nova.length < 10) return statusRec("A nova senha precisa ter pelo menos 10 caracteres.", true);
  if (nova !== confirma) return statusRec("A confirmação não é igual à nova senha.", true);
  const btn = $("btn-rec-enviar");
  btn.disabled = true;
  statusRec("Conferindo o código…");
  try {
    const v = await authPublico("POST", "/verify", { type: "recovery", email: recEmail, token: codigo });
    const token = v.status === 200 && v.dados && v.dados.access_token;
    if (!token) return statusRec(v.status === 429 ? "Muitas tentativas. Aguarde um pouco." : "Código inválido ou expirado.", true);
    statusRec("Salvando a nova senha…");
    const u = await authPublico("PUT", "/user", { password: nova }, token);
    if (u.status !== 200) return statusRec(textoErroAuth(u.status, u.dados) + (u.status === 422 ? "" : " Se continuar, peça um novo código."), true);
    // Encerra todas as sessões da conta (inclusive a desta recuperação): quem tinha a senha antiga é desconectado
    try { await authPublico("POST", "/logout?scope=global", null, token); } catch (_) { /* a senha já foi trocada */ }
    fecharRecuperacao("Senha alterada. Entre com a nova senha.");
  } catch (_) {
    statusRec("Não foi possível falar com o servidor. Tente de novo.", true);
  } finally {
    btn.disabled = false;
  }
}

function aoEnviarRecuperacao(ev) {
  ev.preventDefault();
  return recEtapa === 1 ? pedirCodigoRec() : definirNovaSenhaRec();
}

function ligarEventosRecuperacao() {
  $("btn-esqueci").addEventListener("click", abrirRecuperacao);
  $("btn-rec-voltar").addEventListener("click", () => fecharRecuperacao(""));
  $("btn-rec-reenviar").addEventListener("click", pedirCodigoRec);
  $("form-recuperar").addEventListener("submit", aoEnviarRecuperacao);
}
