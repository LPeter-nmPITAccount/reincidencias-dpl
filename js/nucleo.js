// Núcleo: configuração, sessão, chamadas ao Supabase, formatação e pequenos auxiliares usados por todas as telas.
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

const CFG = window.APP_CONFIG;

const $ = (id) => document.getElementById(id);

const SITUACOES = {
  nao_respondido: { rotulo: "Sem resposta", ordem: 0 },
  enviado: { rotulo: "Aguardando resposta", ordem: 1 },
  sem_notificacao: { rotulo: "Sem envio", ordem: 2 },
  com_pendencia: { rotulo: "Com pendência", ordem: 3 },
  resolvido: { rotulo: "Resolvido", ordem: 4 },
  improcedente: { rotulo: "Improcedente", ordem: 5 },
};

const ROTULO_MOTIVO = { inicial: "inicial", reenvio: "reenvio", escalonamento: "escalonamento" };

let sessao = null;          // { access_token, refresh_token, expires_at, user_id }

let temporizador = null;

function salvarSessao() {
  try {
    if (sessao) sessionStorage.setItem("sessao", JSON.stringify(sessao));
    else sessionStorage.removeItem("sessao");
  } catch (_) { /* sem armazenamento: a sessão vale só enquanto a página estiver aberta */ }
}

function lerSessao() {
  try {
    const s = JSON.parse(sessionStorage.getItem("sessao") || "null");
    return s && s.access_token && s.refresh_token ? s : null;
  } catch (_) { return null; }
}

function agora() { return Math.floor(Date.now() / 1000); }

function guardarTokens(d) {
  sessao = {
    access_token: d.access_token,
    refresh_token: d.refresh_token,
    expires_at: d.expires_at || agora() + (d.expires_in || 3600),
    user_id: d.user && d.user.id ? d.user.id : sessao && sessao.user_id,
  };
  salvarSessao();
}

// Erros do Auth chegam como Error("auth") com .status e .dados (código e mensagem do servidor);
// falha de rede chega como Error("rede"). Use textoErroDe(e) para virar texto na tela.
async function chamarAuth(grant, corpo) {
  let resp;
  try {
    resp = await fetch(CFG.SUPABASE_URL + "/auth/v1/token?grant_type=" + grant, {
      method: "POST",
      headers: { apikey: CFG.SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
  } catch (_) {
    throw new Error("rede");
  }
  if (!resp.ok) {
    let dados = {};
    try { dados = await resp.json(); } catch (_) { /* resposta sem corpo */ }
    throw Object.assign(new Error("auth"), { status: resp.status, dados });
  }
  return resp.json();
}

const MSG_SEM_REDE = "Sem conexão com o servidor. Confira a internet e tente de novo.";

const MSG_ERRO_AUTH = {
  invalid_credentials: "E-mail ou senha incorretos.",
  weak_password: "O servidor recusou essa senha por ser fraca ou já vazada em outros sites. Escolha outra, mais longa e menos comum.",
  same_password: "A nova senha precisa ser diferente da atual.",
  insufficient_aal: "Esta ação exige a verificação em duas etapas nesta sessão. Saia, entre de novo e confirme o código do aplicativo.",
  reauthentication_needed: "Por segurança, confirme com o código enviado ao seu e-mail (use \"Não lembro a senha atual\").",
  reauthentication_not_valid: "Código inválido ou expirado. Peça um novo.",
  otp_expired: "Código expirado. Peça um novo.",
  mfa_verification_failed: "Código incorreto ou vencido. Espere o próximo código do aplicativo e tente de novo.",
  mfa_challenge_expired: "O pedido de código venceu. Tente de novo.",
  captcha_failed: "A verificação de segurança falhou. Tente de novo.",
  over_request_rate_limit: "Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.",
  over_email_send_rate_limit: "Muitos e-mails pedidos em pouco tempo. Aguarde alguns minutos.",
  email_exists: "Esse e-mail já está em uso por outra conta.",
  email_address_invalid: "Esse e-mail não é aceito. Confira o endereço.",
  session_expired: "Sua sessão expirou. Entre novamente.",
  session_not_found: "Sua sessão expirou. Entre novamente.",
  validation_failed: "Os dados enviados não foram aceitos. Confira e tente de novo.",
};

// Resposta de erro do Auth -> frase clara em português + código técnico entre colchetes (ajuda a achar a causa).
function textoErroAuth(status, dados) {
  const c = String((dados && (dados.error_code || dados.code)) || "");
  let t = MSG_ERRO_AUTH[c];
  if (!t) {
    if (status === 429) t = "Muitas tentativas em pouco tempo. Aguarde alguns minutos e tente de novo.";
    else if (status >= 500) t = "O servidor de login está com problema. Tente de novo em instantes.";
    else if (status === 403) t = "O servidor recusou esta ação para a sua sessão.";
    else t = "O servidor recusou o pedido.";
  }
  return t + " [" + (c || "http " + status) + "]";
}

// Erro lançado por chamarAuth (ou pelas etapas do MFA) -> texto; null se não for desse tipo.
function textoErroDe(e) {
  if (e && e.message === "rede") return MSG_SEM_REDE;
  if (e && e.message === "auth") return textoErroAuth(e.status, e.dados);
  return null;
}

async function garantirSessao() {
  if (!sessao) throw new Error("sem-sessao");
  if (sessao.expires_at - agora() > 60) return;
  try {
    guardarTokens(await chamarAuth("refresh_token", { refresh_token: sessao.refresh_token }));
  } catch (e) {
    if (e && e.message === "rede") throw e;   // sem internet não é sessão vencida: não desloga
    throw new Error("sem-sessao");
  }
}

async function consultar(caminho) {
  await garantirSessao();
  const resp = await fetch(CFG.SUPABASE_URL + caminho, {
    headers: {
      apikey: CFG.SUPABASE_KEY,
      Authorization: "Bearer " + sessao.access_token,
      Accept: "application/json",
    },
  });
  if (resp.status === 401) throw new Error("sem-sessao");
  if (!resp.ok) throw new Error("http-" + resp.status);
  return resp.json();
}

const FUSO = "America/Fortaleza";

const fmtDataHora = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
});

const fmtHora = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });

function dataHora(iso) { return iso ? fmtDataHora.format(new Date(iso)) : "-"; }

function hora(iso) { return fmtHora.format(new Date(iso)); }

function txt(v) { return v === null || v === undefined || v === "" ? "-" : String(v); }

// Minutos em texto legível: 95 -> "1 h 35 min"
function fmtMinutos(m) {
  if (m === null || m === undefined || m === "" || !Number.isFinite(Number(m))) return "-";
  const n = Math.round(Number(m));
  const h = Math.floor(n / 60), r = n % 60;
  return h > 0 ? h + " h" + (r ? " " + r + " min" : "") : r + " min";
}

// Número com até 2 casas, no padrão brasileiro (CHI)
function fmtNumero(v) {
  if (v === null || v === undefined || v === "" || !Number.isFinite(Number(v))) return "-";
  return Number(v).toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

// Todos os dados que vêm do arquivo do Único (uma linha da vw_painel_app), na ordem do arquivo
function itensDoUnico(r) {
  return [
    ["Regional", txt(r.regional)], ["Seccional", txt(r.seccional)], ["Município", txt(r.municipio)], ["Conjunto", txt(r.conjunto)],
    ["Equipe", r.equipe ? r.equipe : "Sem equipe"], ["Status no Único", txt(r.status_origem)], ["Estado", txt(r.estado)],
    ["Data de início", r.data_inicio ? dataCompleta(r.data_inicio) : "-"],
    ["Abrangência (ABRG)", txt(r.abrg)], ["Equipamento (PDF)", txt(r.pdf)], ["Alimentador (AL)", txt(r.al)],
    ["Reclamações (NRS)", txt(r.nrs)], ["Clientes (CLTS)", txt(r.clts)], ["CHI", fmtNumero(r.chi)],
    ["Tempo total", fmtMinutos(r.t_total_min)], ["Tempo no status", fmtMinutos(r.t_status_min)],
    ["Equipes atribuídas (NEQ)", txt(r.n_eq)], ["Transformadores sem energia (TFS)", txt(r.tfs)],
    ["Reincidências", "7d " + (r.r07 || 0) + " · 30d " + (r.r30 || 0) + " · 90d " + (r.r90 || 0)],
  ];
}

function normalizar(s) {
  return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

function opcao(valor, rotulo) {
  const o = document.createElement("option");
  o.value = valor;
  o.textContent = rotulo;
  return o;
}

function el(tag, classe, texto) {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
}

function celula(texto, classe) { return el("td", classe || "", texto); }

const fmtCompleta = new Intl.DateTimeFormat("pt-BR", {
  timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
});

const dataCompleta = (iso) => (iso ? fmtCompleta.format(new Date(iso)).replace(", ", " ") : "");

const num = (v) => (typeof v === "number" ? v : null);

async function chamarFuncao(nome, corpo) {
  await garantirSessao();
  const resp = await fetch(CFG.SUPABASE_URL + "/functions/v1/" + nome, {
    method: "POST",
    headers: {
      apikey: CFG.SUPABASE_KEY,
      Authorization: "Bearer " + sessao.access_token,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(corpo),
  });
  let dados = {};
  try { dados = await resp.json(); } catch (_) { /* resposta sem corpo */ }
  return { status: resp.status, dados };
}

let ehAdmin = false;

let podeRespostas = false;

const PAPEIS_RESPOSTAS = ["administrador", "gerente", "coordenador", "supervisor"];

function msgFuncao(status, dados) {
  if (dados && typeof dados.erro === "string") return dados.erro + (dados.com ? " (" + dados.com + ")" : "");
  if (status === 403) return "Sua conta não tem permissão para esta ação.";
  return "Não foi possível concluir. Tente de novo.";
}

const MSG_SEM_SERVIDOR = "Não foi possível falar com o servidor. Confira a função gerenciar-estrutura e a configuração de origem (ALLOWED_ORIGIN).";
