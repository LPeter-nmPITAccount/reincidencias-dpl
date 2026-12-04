// Tela Horários de envio (só administrador): janelas, próximo envio e alerta diário.
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

const DIAS_CURTO = ["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"];

const DIAS_LONGO = ["segunda-feira", "terça-feira", "quarta-feira", "quinta-feira", "sexta-feira", "sábado", "domingo"];

const DIA_ISO = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

let janelasDados = [];

let disparosDados = [];

let horEditando = null;        // janela em edição (null = nova)

let horRemoverArmado = null;

function statusHor(texto, erro) {
  const p = $("hor-status");
  p.textContent = texto || "";
  p.className = "envio-status" + (erro ? " erro" : "");
}

function statusEditorHor(texto, erro) {
  const p = $("hor-editor-status");
  p.textContent = texto || "";
  p.className = "envio-status" + (erro ? " erro" : "");
}

function limparJanelas() {
  janelasDados = [];
  disparosDados = [];
  $("hor-corpo").replaceChildren();
  $("hor-envios-corpo").replaceChildren();
  $("hor-proximo").textContent = "";
  $("hor-aviso").hidden = true;
  fecharEditorHor();
  statusHor("");
}

// Agora, em Fortaleza: { dia: 1..7, minutos desde 00:00, data: "AAAA-MM-DD" }
function agoraFortaleza() {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: FUSO, weekday: "short", hour: "2-digit", minute: "2-digit", hour12: false });
  const p = {};
  for (const x of f.formatToParts(new Date())) p[x.type] = x.value;
  return {
    dia: DIA_ISO[p.weekday],
    minutos: (Number(p.hour) % 24) * 60 + Number(p.minute),
    data: new Date().toLocaleDateString("sv-SE", { timeZone: FUSO }),
  };
}

const emMinutos = (hhmm) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

function proximoEnvio() {
  const ag = agoraFortaleza();
  let melhor = null;
  for (let d = 0; d <= 7; d++) {
    const dia = ((ag.dia - 1 + d) % 7) + 1;
    for (const j of janelasDados) {
      if (!j.ativa || !j.dias_semana.includes(dia)) continue;
      const m = emMinutos(j.horario);
      if (d === 0 && m <= ag.minutos) continue;
      if (!melhor || d < melhor.d || (d === melhor.d && m < melhor.m)) melhor = { d, m, dia, j };
    }
    if (melhor) break;
  }
  return melhor;
}

function estadoHoje(j) {
  const ag = agoraFortaleza();
  if (!j.ativa || !j.dias_semana.includes(ag.dia)) return { texto: "-", lamp: null };
  if (disparosDados.some((x) => x.janela_id === j.id && x.data === ag.data)) return { texto: "Disparada", lamp: "resolvido" };
  const m = emMinutos(j.horario);
  if (m > ag.minutos) return { texto: "Aguardando", lamp: "sem_notificacao" };
  return { texto: "Não disparou hoje", lamp: "enviado" };
}

async function carregarJanelas() {
  statusHor("Carregando…");
  try {
    const { status, dados } = await chamarFuncao("gerenciar-estrutura", { acao: "listar_janelas" });
    if (status === 401) return sair("Sua sessão expirou. Entre novamente.");
    if (status !== 200) return statusHor(msgFuncao(status, dados), true);
    janelasDados = dados.janelas || [];
    disparosDados = dados.disparos || [];
    statusHor("Atualizado às " + hora(new Date().toISOString()) + ".");
    desenharJanelas(dados);
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    statusHor(MSG_SEM_SERVIDOR, true);
  }
}

function desenharJanelas(dados) {
  preencherAlerta(dados.alerta);
  const aviso = $("hor-aviso");
  aviso.hidden = false;
  aviso.textContent = dados.modo_teste
    ? "🧪 Modo teste ligado: todos os cards vão para o chat de teste" + (dados.filtro_tipo ? " (só equipes do tipo " + dados.filtro_tipo + ")" : "") + ". Ninguém mais recebe."
    : "Modo produção: os cards vão para os fiscais e supervisores cadastrados.";

  const prox = proximoEnvio();
  $("hor-proximo").textContent = prox
    ? "Próximo envio: " + (prox.d === 0 ? "hoje" : prox.d === 1 ? "amanhã" : DIAS_LONGO[prox.dia - 1]) + " às " + prox.j.horario + " (" + prox.j.rotulo + ")"
    : "Nenhum envio programado: não há janela ativa.";

  const corpo = $("hor-corpo");
  corpo.replaceChildren();
  for (const j of janelasDados) {
    const tr = el("tr", j.ativa ? "" : "inativa");
    const tdH = el("td"); tdH.append(el("strong", "", j.horario)); tr.appendChild(tdH);
    tr.appendChild(celula(j.rotulo));
    const tdD = el("td");
    for (const d of j.dias_semana) tdD.append(el("span", "dia-chip", DIAS_CURTO[d - 1]));
    tr.appendChild(tdD);
    const tdS = el("td"); tdS.append(el("span", "chat-celula", j.ativa ? "Ativa" : "Desativada")); tr.appendChild(tdS);
    const est = estadoHoje(j);
    const tdHoje = el("td");
    if (est.lamp) {
      const c = el("span", "chat-celula");
      c.append(lampada(est.lamp, false), el("span", "", est.texto));
      tdHoje.appendChild(c);
    } else {
      tdHoje.append(el("span", "muted", est.texto));
    }
    tr.appendChild(tdHoje);
    const tdA = el("td");
    const b = el("button", "secundario", "Editar");
    b.type = "button";
    b.setAttribute("aria-label", "Editar a janela das " + j.horario);
    b.addEventListener("click", () => abrirEditorHor(j));
    tdA.appendChild(b);
    tr.appendChild(tdA);
    corpo.appendChild(tr);
  }
  $("hor-vazio").hidden = janelasDados.length > 0;
  $("hor-tabela").hidden = janelasDados.length === 0;

  const nomeJanela = (id) => { const j = janelasDados.find((x) => x.id === id); return j ? j.horario + " " + j.rotulo : "janela " + id; };
  const ec = $("hor-envios-corpo");
  ec.replaceChildren();
  const envios = dados.envios || [];
  for (const e of envios) {
    const tr = el("tr");
    tr.append(
      celula(dataCompleta(e.quando)),
      celula(e.janela_id ? nomeJanela(e.janela_id) : "-"),
      celula(txt(e.planejados), "num"),
      celula(txt(e.enviados), "num"),
      celula(txt(e.falhas), "num"),
      celula(e.tipo === "envio_bloqueado" ? "Bloqueado (acima do limite)" : e.modo_teste ? "🧪 Teste" : "Produção")
    );
    ec.appendChild(tr);
  }
  $("hor-envios-vazio").hidden = envios.length > 0;
}

function statusAlerta(texto, erro) {
  const p = $("alerta-status");
  p.textContent = texto || "";
  p.className = "envio-status" + (erro ? " erro" : "");
}

function preencherAlerta(a) {
  if (!a) return;
  $("alerta-hora").value = a.hora || "08:30";
  $("alerta-ativo").checked = !!a.ativo;
  $("alerta-so-problema").checked = !!a.so_se_problema;
  const dias = Array.isArray(a.dias) ? a.dias : [1, 2, 3, 4, 5];
  for (const cx of document.querySelectorAll("#alerta-dias input")) cx.checked = dias.includes(Number(cx.value));
}

async function aoSalvarAlerta(ev) {
  ev.preventDefault();
  const dias = [...document.querySelectorAll("#alerta-dias input:checked")].map((cx) => Number(cx.value));
  if (dias.length === 0) return statusAlerta("Escolha ao menos um dia da semana.", true);
  const btn = $("btn-alerta-salvar");
  btn.disabled = true;
  statusAlerta("Salvando…");
  try {
    const r = await chamarFuncao("gerenciar-estrutura", {
      acao: "salvar_alerta", hora: $("alerta-hora").value, dias,
      ativo: $("alerta-ativo").checked, so_se_problema: $("alerta-so-problema").checked,
    });
    if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
    if (r.status !== 200) return statusAlerta(msgFuncao(r.status, r.dados), true);
    statusAlerta($("alerta-ativo").checked ? "Salvo. O alerta chega no horário escolhido." : "Salvo. O alerta está desligado.");
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    statusAlerta(MSG_SEM_SERVIDOR, true);
  } finally {
    btn.disabled = false;
  }
}

async function aoEnviarAlertaAgora() {
  const btn = $("btn-alerta-agora");
  btn.disabled = true;
  statusAlerta("Montando o resumo e enviando…");
  try {
    const r = await chamarFuncao("diagnostico", { acao: "enviar_alerta_agora" });
    if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
    if (r.status !== 200 && !(r.dados && r.dados.erro)) return statusAlerta(msgFuncao(r.status, r.dados), true);
    if (r.dados.ok) statusAlerta("Enviado. Confira o seu Telegram.");
    else statusAlerta(r.dados.erro || "Não foi possível enviar.", true);
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    statusAlerta("Não foi possível falar com a função diagnostico. Ela foi publicada no Supabase?", true);
  } finally {
    btn.disabled = false;
  }
}

function desarmarRemoverHor() {
  if (horRemoverArmado) { clearTimeout(horRemoverArmado); horRemoverArmado = null; }
  $("btn-hor-remover").textContent = "Remover janela";
}

function abrirEditorHor(j) {
  horEditando = j || null;
  desarmarRemoverHor();
  statusEditorHor("");
  $("hor-editor-titulo").textContent = j ? "Editar janela" : "Nova janela";
  $("hor-horario").value = j ? j.horario : "";
  $("hor-rotulo").value = j ? j.rotulo : "";
  $("hor-ativa").checked = j ? j.ativa : true;
  const dias = j ? j.dias_semana : [1, 2, 3, 4, 5];
  for (const cx of document.querySelectorAll("#hor-dias input")) cx.checked = dias.includes(Number(cx.value));
  // Só dá para remover janela que nunca foi usada; as demais, só desativar
  $("btn-hor-remover").hidden = !(j && !j.usada);
  if (j && j.usada) statusEditorHor("Esta janela já tem envios registrados: dá para desativar, mas não para remover.");
  $("hor-editor").hidden = false;
  $("hor-editor").scrollIntoView({ block: "start" });
  $("hor-horario").focus();
}

function fecharEditorHor() {
  horEditando = null;
  desarmarRemoverHor();
  $("hor-editor").hidden = true;
  statusEditorHor("");
}

async function aoSalvarJanela(ev) {
  ev.preventDefault();
  const dias = [...document.querySelectorAll("#hor-dias input:checked")].map((cx) => Number(cx.value));
  if (dias.length === 0) return statusEditorHor("Escolha ao menos um dia da semana.", true);
  const btn = $("btn-hor-salvar");
  btn.disabled = true;
  statusEditorHor("Salvando…");
  try {
    const corpo = { acao: "salvar_janela", horario: $("hor-horario").value, rotulo: $("hor-rotulo").value, dias, ativa: $("hor-ativa").checked };
    if (horEditando) corpo.id = horEditando.id;
    const r = await chamarFuncao("gerenciar-estrutura", corpo);
    if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
    if (r.status !== 200) return statusEditorHor(msgFuncao(r.status, r.dados), true);
    fecharEditorHor();
    await carregarJanelas();
    statusHor("Salvo. Vale a partir do próximo minuto.");
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    statusEditorHor(MSG_SEM_SERVIDOR, true);
  } finally {
    btn.disabled = false;
  }
}

// Remover pede um segundo clique para confirmar
async function aoRemoverJanela() {
  if (!horEditando) return;
  if (!horRemoverArmado) {
    $("btn-hor-remover").textContent = "Clique de novo para confirmar";
    horRemoverArmado = setTimeout(desarmarRemoverHor, 5000);
    return;
  }
  desarmarRemoverHor();
  statusEditorHor("Removendo…");
  try {
    const r = await chamarFuncao("gerenciar-estrutura", { acao: "remover_janela", id: horEditando.id });
    if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
    if (r.status !== 200) return statusEditorHor(msgFuncao(r.status, r.dados), true);
    fecharEditorHor();
    await carregarJanelas();
    statusHor("Janela removida.");
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    statusEditorHor(MSG_SEM_SERVIDOR, true);
  }
}
