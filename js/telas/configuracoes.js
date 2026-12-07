// Tela Configurações (só administrador): regras do bot, aviso de pendências e motivos prontos da pendência.
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

// Valores usados quando o parâmetro ainda não existe no banco (iguais aos do sistema)
const PADRAO_CFG = {
  janelas_ate_escalonar: 1,
  reabrir_se_reincidencia_aumentar: true,
  janela_edicao_horas: 48,
  janela_evidencia_horas: 48,
  evidencias_dias: 180,
  recorrencia_limite: 3,
  recorrencia_dias: 90,
  pendencias_aviso_ativo: true,
  pendencias_aviso_hora: "17:30",
  pendencias_aviso_dias: [1, 2, 3, 4, 5],
};

let motivosDados = [];
let maxMotivosAtivos = 12;
let motivoEditando = null;

function statusCfg(texto, erro) {
  const p = $("cfg-status");
  p.textContent = texto || "";
  p.className = "envio-status" + (erro ? " erro" : "");
}

function statusMotivo(texto, erro) {
  const p = $("cfg-motivo-status");
  p.textContent = texto || "";
  p.className = "envio-status" + (erro ? " erro" : "");
}

function valorCfg(parametros, chave) {
  const v = parametros[chave];
  return v === undefined || v === null ? PADRAO_CFG[chave] : v;
}

async function carregarConfig() {
  statusCfg("Carregando…");
  fecharEditorMotivo();
  try {
    const r = await chamarFuncao("gerenciar-estrutura", { acao: "listar_config" });
    if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
    if (r.status !== 200) return statusCfg(msgFuncao(r.status, r.dados), true);
    const p = r.dados.parametros || {};
    $("cfg-escalonar").value = valorCfg(p, "janelas_ate_escalonar");
    $("cfg-edicao").value = valorCfg(p, "janela_edicao_horas");
    $("cfg-evidencia").value = valorCfg(p, "janela_evidencia_horas");
    $("cfg-dias-fotos").value = valorCfg(p, "evidencias_dias");
    $("cfg-rec-limite").value = valorCfg(p, "recorrencia_limite");
    $("cfg-rec-dias").value = valorCfg(p, "recorrencia_dias");
    $("cfg-reabrir").checked = valorCfg(p, "reabrir_se_reincidencia_aumentar") === true;
    $("cfg-aviso-ativo").checked = valorCfg(p, "pendencias_aviso_ativo") === true;
    $("cfg-aviso-hora").value = valorCfg(p, "pendencias_aviso_hora");
    const dias = valorCfg(p, "pendencias_aviso_dias");
    for (const cx of document.querySelectorAll("#cfg-aviso-dias input")) cx.checked = Array.isArray(dias) && dias.includes(Number(cx.value));

    maxMotivosAtivos = r.dados.max_motivos_ativos || 12;
    motivosDados = Array.isArray(r.dados.motivos) ? r.dados.motivos : [];
    const semTabela = r.dados.motivos === null;
    $("cfg-motivos-aviso").hidden = !semTabela;
    $("cfg-motivos-aviso").textContent = semTabela ? "A lista de motivos ainda não existe no banco. Rode a migração 040 no SQL Editor." : "";
    $("btn-cfg-motivo-novo").disabled = semTabela;
    desenharMotivos();
    statusCfg("");
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    statusCfg(MSG_SEM_SERVIDOR, true);
  }
}

async function aoSalvarConfig(ev) {
  ev.preventDefault();
  const dias = [...document.querySelectorAll("#cfg-aviso-dias input:checked")].map((cx) => Number(cx.value));
  if (dias.length === 0) return statusCfg("Escolha ao menos um dia da semana para o aviso de pendências.", true);
  const btn = $("btn-cfg-salvar");
  btn.disabled = true;
  statusCfg("Salvando…");
  try {
    const r = await chamarFuncao("gerenciar-estrutura", {
      acao: "salvar_parametros",
      valores: {
        janelas_ate_escalonar: Number($("cfg-escalonar").value),
        janela_edicao_horas: Number($("cfg-edicao").value),
        janela_evidencia_horas: Number($("cfg-evidencia").value),
        evidencias_dias: Number($("cfg-dias-fotos").value),
        recorrencia_limite: Number($("cfg-rec-limite").value),
        recorrencia_dias: Number($("cfg-rec-dias").value),
        reabrir_se_reincidencia_aumentar: $("cfg-reabrir").checked,
        pendencias_aviso_ativo: $("cfg-aviso-ativo").checked,
        pendencias_aviso_hora: $("cfg-aviso-hora").value,
        pendencias_aviso_dias: dias,
      },
    });
    if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
    if (r.status !== 200) return statusCfg(msgFuncao(r.status, r.dados), true);
    const n = r.dados.alteradas || 0;
    statusCfg(n === 0 ? "Nada mudou." : "Salvo (" + n + (n === 1 ? " configuração alterada" : " configurações alteradas") + "). Vale já para as próximas mensagens.");
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    statusCfg(MSG_SEM_SERVIDOR, true);
  } finally {
    btn.disabled = false;
  }
}

function desenharMotivos() {
  const corpo = $("cfg-motivos-corpo");
  corpo.replaceChildren();
  for (const m of motivosDados) {
    const tr = el("tr", m.ativo ? "" : "inativa");
    const tdSit = el("td");
    const c = el("span", "chat-celula");
    c.append(lampada(m.ativo ? "resolvido" : "nao_respondido", false), el("span", "", m.ativo ? "Ativo" : "Escondido"));
    tdSit.appendChild(c);
    const tdA = el("td");
    const b = el("button", "secundario", "Editar");
    b.type = "button";
    b.setAttribute("aria-label", "Editar o motivo " + m.rotulo);
    b.addEventListener("click", () => abrirEditorMotivo(m));
    tdA.appendChild(b);
    tr.append(celula(String(m.ordem), "num"), celula(m.rotulo), tdSit, tdA);
    corpo.appendChild(tr);
  }
  $("cfg-motivos-vazio").hidden = motivosDados.length > 0 || $("cfg-motivos-aviso").hidden === false;
  $("cfg-motivos-tabela").hidden = motivosDados.length === 0;
  const ativos = motivosDados.filter((m) => m.ativo).length;
  if (ativos > 10 && $("cfg-motivos-aviso").hidden) {
    $("cfg-motivos-aviso").hidden = false;
    $("cfg-motivos-aviso").textContent = ativos + " motivos ativos: lista grande cansa o fiscal de novo. Considere esconder alguns.";
  }
}

function abrirEditorMotivo(m) {
  motivoEditando = m || null;
  statusMotivo("");
  $("cfg-motivo-titulo").textContent = m ? "Editar motivo" : "Novo motivo";
  $("cfg-motivo-rotulo").value = m ? m.rotulo : "";
  const proxima = motivosDados.reduce((mx, x) => Math.max(mx, x.ordem), 0) + 10;
  $("cfg-motivo-ordem").value = m ? m.ordem : Math.min(proxima, 999);
  $("cfg-motivo-ativo").checked = m ? m.ativo : true;
  $("cfg-motivo-form").hidden = false;
  $("cfg-motivo-rotulo").focus();
}

function fecharEditorMotivo() {
  motivoEditando = null;
  $("cfg-motivo-form").hidden = true;
  statusMotivo("");
}

async function aoSalvarMotivo(ev) {
  ev.preventDefault();
  const btn = $("btn-cfg-motivo-salvar");
  btn.disabled = true;
  statusMotivo("Salvando…");
  try {
    const corpo = {
      acao: "salvar_motivo", rotulo: $("cfg-motivo-rotulo").value,
      ordem: Number($("cfg-motivo-ordem").value), ativo: $("cfg-motivo-ativo").checked,
    };
    if (motivoEditando) corpo.id = motivoEditando.id;
    const r = await chamarFuncao("gerenciar-estrutura", corpo);
    if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
    if (r.status !== 200) return statusMotivo(msgFuncao(r.status, r.dados), true);
    await carregarConfig();
    statusCfg("Motivo salvo. O bot já usa a lista nova.");
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    statusMotivo(MSG_SEM_SERVIDOR, true);
  } finally {
    btn.disabled = false;
  }
}
