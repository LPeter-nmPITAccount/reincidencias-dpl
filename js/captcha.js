// CAPTCHA (Cloudflare Turnstile) nas telas que pedem senha ou mandam e-mail: login, recuperar senha e Meu perfil.
// Só funciona se CFG.TURNSTILE_SITE_KEY estiver preenchida (js/config.js). Vazia = nada aparece e nada muda.
// A chave do site é pública; a chave SECRETA fica só no painel do Supabase (Authentication > Bot and Abuse Protection).
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

const captchas = {};            // id do contêiner -> { widget, token }
let turnstileCarregando = null;

function captchaAtivo() { return !!CFG.TURNSTILE_SITE_KEY; }

function carregarTurnstile() {
  if (window.turnstile) return Promise.resolve();
  if (!turnstileCarregando) {
    turnstileCarregando = new Promise((ok, falha) => {
      const s = document.createElement("script");
      s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
      s.async = true;
      s.onload = () => ok();
      s.onerror = () => { turnstileCarregando = null; falha(new Error("captcha-indisponivel")); };
      document.head.appendChild(s);
    });
  }
  return turnstileCarregando;
}

// Desenha o widget dentro do contêiner (que precisa estar visível). Chamar de novo não duplica.
async function montarCaptcha(idContainer) {
  if (!captchaAtivo()) return;
  const c = captchas[idContainer] || (captchas[idContainer] = { widget: null, token: "" });
  if (c.widget !== null) return;
  c.widget = "montando";
  try {
    await carregarTurnstile();
    c.widget = window.turnstile.render("#" + idContainer, {
      sitekey: CFG.TURNSTILE_SITE_KEY,
      theme: "auto",
      language: "pt-br",
      callback: (t) => { c.token = t; },
      "expired-callback": () => { c.token = ""; },
      "error-callback": () => { c.token = ""; },
    });
  } catch (_) {
    c.widget = null;   // sem internet ou bloqueado: tenta de novo na próxima vez que a tela abrir
  }
}

// Token da verificação (vale uma vez só). Texto vazio = ainda não terminou.
function tokenCaptcha(idContainer) {
  const c = captchas[idContainer];
  return c ? c.token : "";
}

// Depois de gastar o token, pede outro (o Turnstile resolve sozinho, quase sempre sem o usuário ver)
function renovarCaptcha(idContainer) {
  const c = captchas[idContainer];
  if (!c) return;
  c.token = "";
  if (c.widget !== null && c.widget !== "montando" && window.turnstile) {
    try { window.turnstile.reset(c.widget); } catch (_) { /* widget já removido */ }
  }
}

const MSG_CAPTCHA_PENDENTE = "A verificação de segurança ainda não terminou. Aguarde um instante e tente de novo. Se ela não aparecer, recarregue a página.";
const MSG_CAPTCHA_FALHOU = "A verificação de segurança falhou. Tente de novo.";

// Corpo extra para as chamadas ao Auth: { gotrue_meta_security: { captcha_token } }, ou {} se o CAPTCHA estiver desligado.
// Gasta o token e já pede outro. Devolve null se o token ainda não está pronto.
function corpoCaptcha(idContainer) {
  if (!captchaAtivo()) return {};
  const token = tokenCaptcha(idContainer);
  if (!token) return null;
  renovarCaptcha(idContainer);
  return { gotrue_meta_security: { captcha_token: token } };
}

function ehErroCaptcha(status, dados) {
  const c = String((dados && (dados.error_code || dados.code)) || "");
  const m = String((dados && (dados.msg || dados.message || dados.error_description)) || "").toLowerCase();
  return c === "captcha_failed" || m.includes("captcha");
}
