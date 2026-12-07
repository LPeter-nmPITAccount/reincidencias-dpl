// Tela Acompanhamento: dados, filtros, ordenação, tabela, detalhes, paginação e exportação CSV/Excel.
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

let linhas = [];            // linhas da vw_painel_app

let ordem = { chave: "situacao", direcao: 1 };

const filtros = { busca: "", situacao: "", fiscal: "", status: "", tipo: "", processo: "", inativas: false, recorrentes: false };

// Paginação (a escolha de linhas por página fica lembrada neste navegador)
const OPCOES_POR_PAGINA = [10, 20, 35];

let pagina = 1;

let porPagina = lerPorPagina();

function lerPorPagina() {
  try {
    const n = Number(localStorage.getItem("porPagina"));
    return OPCOES_POR_PAGINA.includes(n) ? n : 20;
  } catch (_) { return 20; }
}

function guardarPorPagina(n) {
  try { localStorage.setItem("porPagina", String(n)); } catch (_) { /* sem armazenamento: vale só nesta visita */ }
}

async function atualizar() {
  const btn = $("btn-atualizar");
  btn.disabled = true;
  try {
    linhas = await consultar("/rest/v1/vw_painel_app?select=*&order=oe_numero.desc&limit=2000");
    const aviso = $("aviso");
    aviso.hidden = linhas.length < 2000;
    if (!aviso.hidden) aviso.textContent = "Mostrando só as primeiras 2000 linhas. Use os filtros.";
    $("atualizado").textContent = "Atualizado às " + hora(new Date().toISOString());
    montarFiltroFiscal();
    montarFiltroStatus();
    montarFiltroTipo();
    montarFiltroProcesso();
    desenhar();
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    $("atualizado").textContent = "Não foi possível atualizar agora.";
  } finally {
    btn.disabled = false;
  }
}

function linhasVisiveisSemSituacao() {
  const q = normalizar(filtros.busca);
  return linhas.filter((r) => {
    if (r.ativa === false && !(ehAdmin && filtros.inativas)) return false;
    if (filtros.recorrentes && !r.recorrente) return false;
    if (filtros.fiscal === "__sem__") { if (r.fiscal || !r.equipe) return false; }
    else if (filtros.fiscal && r.fiscal !== filtros.fiscal) return false;
    if (filtros.status && r.status_origem !== filtros.status) return false;
    if (filtros.tipo === "__sem__") { if (r.tipo_equipe) return false; }
    else if (filtros.tipo && r.tipo_equipe !== filtros.tipo) return false;
    if (filtros.processo === "__sem__") { if (r.processo_equipe) return false; }
    else if (filtros.processo && r.processo_equipe !== filtros.processo) return false;
    if (q) {
      const alvo = normalizar([r.oe_numero, r.pdf, r.municipio, r.conjunto, r.equipe, r.status_origem].join(" "));
      if (!alvo.includes(q)) return false;
    }
    return true;
  });
}

function montarFiltroFiscal() {
  const sel = $("f-fiscal");
  const atual = filtros.fiscal;
  const nomes = [...new Set(linhas.map((r) => r.fiscal).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  sel.replaceChildren(opcao("", "Todos os fiscais"), opcao("__sem__", "Sem fiscal cadastrado"));
  for (const n of nomes) sel.appendChild(opcao(n, n));
  sel.value = [...sel.options].some((o) => o.value === atual) ? atual : "";
  filtros.fiscal = sel.value;
}

function montarFiltroStatus() {
  const sel = $("f-status");
  const atual = filtros.status;
  const nomes = [...new Set(linhas.map((r) => r.status_origem).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  sel.replaceChildren(opcao("", "Todos os status"));
  for (const n of nomes) sel.appendChild(opcao(n, n));
  sel.value = nomes.includes(atual) ? atual : "";
  filtros.status = sel.value;
}

// Tipo e processo vêm do cadastro da equipe (Total Consolidado). Vazio = equipe sem cadastro ou sem equipe.
function montarFiltroCadastro(idSelect, campo, chaveFiltro, rotuloTodos) {
  const sel = $(idSelect);
  const atual = filtros[chaveFiltro];
  const nomes = [...new Set(linhas.map((r) => r[campo]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
  sel.replaceChildren(opcao("", rotuloTodos));
  for (const n of nomes) sel.appendChild(opcao(n, n));
  if (linhas.some((r) => !r[campo])) sel.appendChild(opcao("__sem__", "Sem cadastro / sem equipe"));
  sel.value = [...sel.options].some((o) => o.value === atual) ? atual : "";
  filtros[chaveFiltro] = sel.value;
}

function montarFiltroTipo() { montarFiltroCadastro("f-tipo", "tipo_equipe", "tipo", "Todos os tipos"); }

function montarFiltroProcesso() { montarFiltroCadastro("f-processo", "processo_equipe", "processo", "Todos os processos"); }

function montarFiltroSituacao() {
  const sel = $("f-situacao");
  sel.replaceChildren(opcao("", "Todas as situações"));
  for (const [k, v] of Object.entries(SITUACOES).sort((a, b) => a[1].ordem - b[1].ordem)) sel.appendChild(opcao(k, v.rotulo));
}

// Colunas da tabela principal. Município, tipo, processo, clientes, último envio e envios ficam no "Detalhes"
// (continuam nos filtros e nas exportações).
const COLUNAS = [
  { chave: "oe_numero", titulo: "OE" },
  { chave: "pdf", titulo: "Equipamento" },
  { chave: "equipe", titulo: "Equipe" },
  { chave: "status_origem", titulo: "Status no Único" },
  { chave: "fiscal", titulo: "Fiscal" },
  { chave: "r90", titulo: "Reincidências 7d / 30d / 90d" },
  { chave: "situacao", titulo: "Situação" },
  { chave: "respondido_em", titulo: "Resposta" },
];

function valorOrdenacao(r, chave) {
  if (chave === "situacao") return SITUACOES[r.situacao] ? SITUACOES[r.situacao].ordem : 99;
  return r[chave];
}

function comparar(a, b) {
  const va = valorOrdenacao(a, ordem.chave);
  const vb = valorOrdenacao(b, ordem.chave);
  const naoA = va === null || va === undefined, naoB = vb === null || vb === undefined;
  if (naoA && naoB) return 0;
  if (naoA) return 1;        // vazios sempre por último
  if (naoB) return -1;
  let c;
  if (typeof va === "number" && typeof vb === "number") c = va - vb;
  else c = String(va).localeCompare(String(vb), "pt-BR", { numeric: true });
  if (c === 0 && ordem.chave === "situacao") c = (b.r90 || 0) - (a.r90 || 0); // desempate: mais reincidente primeiro
  return c * ordem.direcao;
}

function alternarSituacao(chave) {
  pagina = 1;
  filtros.situacao = filtros.situacao === chave ? "" : chave;
  $("f-situacao").value = filtros.situacao;
  desenhar();
}

function lampada(sit, piscando) {
  const l = el("span", "lampada" + (piscando ? " piscando" : ""));
  l.dataset.sit = sit;
  l.setAttribute("aria-hidden", "true");
  return l;
}

// Resumo em "sala de controle": total, régua proporcional e legenda (que também filtra)
function desenharResumo(base) {
  const cont = $("resumo");
  const contagem = {};
  for (const r of base) contagem[r.situacao] = (contagem[r.situacao] || 0) + 1;
  cont.replaceChildren();

  const ordenadas = Object.entries(SITUACOES).sort((a, b) => a[1].ordem - b[1].ordem);

  const topo = el("div", "sit-topo");
  topo.append(el("span", "sit-total", String(base.length)), el("span", "muted", base.length === 1 ? "ocorrência" : "ocorrências"));

  const barra = el("div", "barra");
  barra.setAttribute("aria-hidden", "true"); // a legenda abaixo é a versão acessível
  if (filtros.situacao) barra.dataset.filtro = filtros.situacao;
  for (const [k, v] of ordenadas) {
    const n = contagem[k] || 0;
    if (!n) continue;
    const seg = el("div", "seg" + (filtros.situacao === k ? " ativo" : ""));
    seg.dataset.sit = k;
    seg.style.flexGrow = String(n);
    seg.title = v.rotulo + ": " + n;
    seg.addEventListener("click", () => alternarSituacao(k));
    barra.appendChild(seg);
  }

  const legenda = el("div", "legenda");
  const itens = [["", "Todas", base.length]].concat(ordenadas.map(([k, v]) => [k, v.rotulo, contagem[k] || 0]));
  for (const [chave, rotulo, n] of itens) {
    const b = el("button", "leg");
    b.type = "button";
    b.dataset.sit = chave || "todas";
    b.setAttribute("aria-pressed", String(filtros.situacao === chave));
    b.append(lampada(chave || "todas", chave === "nao_respondido" && n > 0), el("span", "leg-num", String(n)), el("span", "leg-rot", rotulo));
    b.addEventListener("click", () => alternarSituacao(chave));
    legenda.appendChild(b);
  }

  cont.append(topo, barra, legenda);
}

function desenharCabecalho() {
  const tr = $("cabecalho");
  tr.replaceChildren();
  for (const c of COLUNAS) {
    const th = el("th", c.num ? "num" : "");
    th.scope = "col";
    const ativa = ordem.chave === c.chave;
    th.setAttribute("aria-sort", ativa ? (ordem.direcao === 1 ? "ascending" : "descending") : "none");
    const b = el("button", "", c.titulo + (ativa ? (ordem.direcao === 1 ? " ▲" : " ▼") : ""));
    b.type = "button";
    b.addEventListener("click", () => {
      pagina = 1;
      ordem = ordem.chave === c.chave ? { chave: c.chave, direcao: -ordem.direcao } : { chave: c.chave, direcao: 1 };
      desenhar();
    });
    th.appendChild(b);
    tr.appendChild(th);
  }
  const thAcoes = el("th");
  thAcoes.scope = "col";
  thAcoes.append(el("span", "so-leitor", "Ações"));
  tr.appendChild(thAcoes);
}

function desenharLinha(r) {
  const respondida = r.situacao === "resolvido" || r.situacao === "com_pendencia" || r.situacao === "improcedente";
  const tr = el("tr", "clicavel l-" + (SITUACOES[r.situacao] ? r.situacao : "sem_notificacao") + (r.ativa === false ? " inativa" : ""));

  const tdOe = el("td");
  tdOe.append(el("strong", "", txt(r.oe_numero) + (r.oe_sufixo ? " (" + r.oe_sufixo + ")" : "")));
  if (r.ativa === false) tdOe.append(el("span", "tag-inativa", "encerrada no Único"));
  tr.appendChild(tdOe);
  const tdPdf = el("td");
  tdPdf.append(txt(r.pdf));
  if (r.recorrente) {
    const selo = el("span", "tag-recorrente", "🔁 recorrente (" + r.recorrencias + ")");
    selo.title = "Este equipamento teve " + r.recorrencias + " ocorrências no prazo configurado";
    tdPdf.append(selo);
  }
  tr.appendChild(tdPdf);

  // Sem equipe = o Único ainda não despachou ("Aguardando despacho"): o status explica o motivo
  const tdEquipe = el("td");
  if (r.equipe) tdEquipe.textContent = r.equipe;
  else tdEquipe.append(el("span", "muted", "Sem equipe"));

  const tdStatus = el("td");
  const aguardando = normalizar(r.status_origem) === "aguardando despacho";
  const chip = el("span", "chip-status" + (aguardando ? " destaque" : ""), txt(r.status_origem));
  if (aguardando) chip.title = "Ainda sem equipe: o Único marca como aguardando despacho";
  tdStatus.appendChild(chip);

  const tdFiscal = el("td");
  if (!r.equipe) tdFiscal.append(el("span", "muted", "Aguarda equipe"));
  else tdFiscal.textContent = r.fiscal ? r.fiscal : "Sem fiscal cadastrado";

  tr.append(tdEquipe, tdStatus, tdFiscal);
  tr.appendChild(tdReincidencias(r));

  const tdSit = el("td");
  const info = SITUACOES[r.situacao] || { rotulo: r.situacao };
  tdSit.appendChild(el("span", "selo s-" + (SITUACOES[r.situacao] ? r.situacao : "sem_notificacao"), info.rotulo));
  if (r.ultimo_motivo && !respondida) {
    tdSit.append(el("div", "muted", ROTULO_MOTIVO[r.ultimo_motivo] || r.ultimo_motivo));
  }
  tr.appendChild(tdSit);

  const tdResp = celula(r.respondido_em ? dataHora(r.respondido_em) : "-");
  if (r.respondido_em && r.respondido_por_nome) tdResp.title = "Respondido por " + r.respondido_por_nome;
  tr.appendChild(tdResp);

  // Ações: Detalhes (também abre ao clicar na linha) e Evidências
  const tdAc = el("td", "acoes-linha");
  const det = el("button", "secundario link-evidencia", "Detalhes");
  det.type = "button";
  det.setAttribute("aria-label", "Ver os detalhes da OE " + r.oe_numero);
  det.addEventListener("click", () => abrirDetalhes(r));
  tdAc.append(det);
  if (podeRespostas && respondida) {
    const ev = el("button", "secundario link-evidencia", "📷 Evidências");
    ev.type = "button";
    ev.setAttribute("aria-label", "Ver as evidências da OE " + r.oe_numero);
    ev.addEventListener("click", () => irParaResposta(r.oe_numero));
    tdAc.append(ev);
  }
  tr.appendChild(tdAc);

  tr.addEventListener("click", (ev) => {
    if (ev.target.closest("button, a")) return;
    if (window.getSelection && String(window.getSelection())) return;   // quem está selecionando texto para copiar não abre a janela
    abrirDetalhes(r);
  });
  return tr;
}

function tdReincidencias(r) {
  const tdReinc = el("td");
  const chips = el("div", "chips");
  for (const [rot, val, prazo] of [["7d", r.r07, "7 dias"], ["30d", r.r30, "30 dias"], ["90d", r.r90, "90 dias"]]) {
    const chip = el("span", "chip" + (val > 0 ? " ativo" : ""), rot + " " + (val || 0));
    chip.title = "Reincidências nos últimos " + prazo;
    chips.appendChild(chip);
  }
  tdReinc.appendChild(chips);
  return tdReinc;
}

// Janela com tudo da OE (o que saiu da tabela principal para ela ficar enxuta)
function abrirDetalhes(r) {
  const dlg = $("det-dialogo");
  $("det-dlg-titulo").textContent = "OE " + txt(r.oe_numero) + (r.oe_sufixo ? " (" + r.oe_sufixo + ")" : "");
  const dados = $("det-dlg-dados");
  dados.replaceChildren();
  const info = SITUACOES[r.situacao] || { rotulo: txt(r.situacao) };
  const itens = [
    ...itensDoUnico(r),
    ["Tipo de equipe", txt(r.tipo_equipe)], ["Processo", txt(r.processo_equipe)],
    ["Fiscal", !r.equipe ? "Aguarda equipe" : (r.fiscal ? r.fiscal : "Sem fiscal cadastrado")],
    ["Supervisor", txt(r.supervisor)], ["Coordenador", txt(r.coordenador)],
    ["Situação", info.rotulo],
    ["Último envio", r.ultimo_envio ? dataCompleta(r.ultimo_envio) : "-"], ["Envios", String(r.qtd_envios || 0)],
    ["Respondido em", r.respondido_em ? dataCompleta(r.respondido_em) : "-"],
    ["Respondido por", txt(r.respondido_por_nome)],
  ];
  if (r.recorrente) itens.push(["Recorrência", r.recorrencias + " ocorrências deste equipamento (PDF) no prazo configurado"]);
  if (r.ativa === false) itens.push(["Observação", "Encerrada no Único (não veio no último arquivo)"]);
  for (const [t, v] of itens) {
    const d = el("div");
    d.append(el("dt", "", t), el("dd", "", v));
    dados.appendChild(d);
  }
  const bt = $("det-dlg-evidencias");
  const respondida = r.situacao === "resolvido" || r.situacao === "com_pendencia" || r.situacao === "improcedente";
  bt.hidden = !(podeRespostas && respondida);
  bt.onclick = () => { dlg.close(); irParaResposta(r.oe_numero); };
  if (!dlg.open) dlg.showModal();
}

function desenhar() {
  const base = linhasVisiveisSemSituacao();
  desenharResumo(base);
  desenharCabecalho();

  const exibidas = (filtros.situacao ? base.filter((r) => r.situacao === filtros.situacao) : base).slice().sort(comparar);

  const totalPaginas = Math.max(1, Math.ceil(exibidas.length / porPagina));
  if (pagina > totalPaginas) pagina = totalPaginas;
  if (pagina < 1) pagina = 1;
  const daPagina = exibidas.slice((pagina - 1) * porPagina, pagina * porPagina);

  const corpo = $("corpo");
  corpo.replaceChildren();
  const frag = document.createDocumentFragment();
  for (const r of daPagina) frag.appendChild(desenharLinha(r));
  corpo.appendChild(frag);

  exibidasAtuais = exibidas; // a exportação leva todas as linhas filtradas, não só a página
  $("vazio").hidden = exibidas.length > 0;
  $("tabela").hidden = exibidas.length === 0;
  $("contagem").textContent = exibidas.length + " ocorrências com estes filtros (" + linhas.length + " no total)";
  desenharPaginacao(exibidas.length, totalPaginas);
}

function desenharPaginacao(total, totalPaginas) {
  $("paginacao").hidden = total === 0;
  const ini = (pagina - 1) * porPagina + 1;
  const fim = Math.min(pagina * porPagina, total);
  $("pag-info").textContent = total ? "Mostrando " + ini + "–" + fim + " de " + total : "";
  $("f-por-pagina").value = String(porPagina);

  const cont = $("pag-botoes");
  cont.replaceChildren();
  cont.hidden = totalPaginas <= 1;

  const botao = (rotulo, alvo, opcoes) => {
    const o = opcoes || {};
    const b = el("button", "pag-btn" + (o.atual ? " atual" : ""), rotulo);
    b.type = "button";
    b.disabled = !!o.desativado;
    if (o.aria) b.setAttribute("aria-label", o.aria);
    if (o.atual) b.setAttribute("aria-current", "page");
    b.addEventListener("click", () => {
      pagina = alvo;
      desenhar();
      document.querySelector(".tabela-wrap").scrollIntoView({ block: "start" });
    });
    return b;
  };

  cont.appendChild(botao("‹", pagina - 1, { desativado: pagina === 1, aria: "Página anterior" }));
  const mostrar = [...new Set([1, pagina - 1, pagina, pagina + 1, totalPaginas])]
    .filter((n) => n >= 1 && n <= totalPaginas)
    .sort((a, b) => a - b);
  let anterior = 0;
  for (const n of mostrar) {
    if (n - anterior > 1) cont.appendChild(el("span", "pag-gap", "…"));
    cont.appendChild(botao(String(n), n, { atual: n === pagina, aria: "Página " + n }));
    anterior = n;
  }
  cont.appendChild(botao("›", pagina + 1, { desativado: pagina === totalPaginas, aria: "Próxima página" }));
}

// Exporta exatamente o que está na tela (com os filtros e a ordem atuais).
let exibidasAtuais = [];

const COLUNAS_EXPORT = [
  { titulo: "OE", valor: (r) => r.oe_numero, largura: 10 },
  { titulo: "Sufixo da OE", valor: (r) => r.oe_sufixo, largura: 12 },
  { titulo: "Equipamento", valor: (r) => r.pdf, largura: 18 },
  { titulo: "OEs do PDF no prazo", valor: (r) => num(r.recorrencias), largura: 14 },
  { titulo: "Ativa no Único", valor: (r) => (r.ativa === false ? "Não" : "Sim"), largura: 14 },
  { titulo: "Regional", valor: (r) => r.regional, largura: 16 },
  { titulo: "Município", valor: (r) => r.municipio, largura: 22 },
  { titulo: "Conjunto", valor: (r) => r.conjunto, largura: 22 },
  { titulo: "Equipe", valor: (r) => r.equipe, largura: 16 },
  { titulo: "Tipo de equipe", valor: (r) => r.tipo_equipe, largura: 26 },
  { titulo: "Processo da equipe", valor: (r) => r.processo_equipe, largura: 20 },
  { titulo: "Status no Único", valor: (r) => r.status_origem, largura: 20 },
  { titulo: "Estado no Único", valor: (r) => r.estado, largura: 20 },
  { titulo: "Fiscal", valor: (r) => r.fiscal, largura: 26 },
  { titulo: "Supervisor", valor: (r) => r.supervisor, largura: 26 },
  { titulo: "Coordenador", valor: (r) => r.coordenador, largura: 26 },
  { titulo: "R07", valor: (r) => num(r.r07), largura: 7 },
  { titulo: "R30", valor: (r) => num(r.r30), largura: 7 },
  { titulo: "R90", valor: (r) => num(r.r90), largura: 7 },
  { titulo: "Clientes", valor: (r) => num(r.clts), largura: 10 },
  { titulo: "NRs", valor: (r) => num(r.nrs), largura: 8 },
  { titulo: "Situação", valor: (r) => (SITUACOES[r.situacao] ? SITUACOES[r.situacao].rotulo : r.situacao), largura: 20 },
  { titulo: "Último motivo de envio", valor: (r) => r.ultimo_motivo, largura: 18 },
  { titulo: "Último envio", valor: (r) => dataCompleta(r.ultimo_envio), largura: 18 },
  { titulo: "Respondido em", valor: (r) => dataCompleta(r.respondido_em), largura: 18 },
  { titulo: "Respondido por", valor: (r) => r.respondido_por_nome, largura: 26 },
  { titulo: "Envios", valor: (r) => num(r.qtd_envios), largura: 8 },
];

function nomeArquivoExport() {
  // "2026-11-30 16:55:47" (horário de Fortaleza) -> "2026-11-30_1655"
  return "reincidencias_" + new Date().toLocaleString("sv-SE", { timeZone: FUSO }).replace(" ", "_").replace(/:/g, "").slice(0, 15);
}

function baixar(blob, nome) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = nome;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function exportar(formato) {
  const status = $("export-status");
  if (exibidasAtuais.length === 0) { status.textContent = "Não há linhas para exportar."; return; }
  const botoes = [$("btn-csv"), $("btn-xlsx")];
  botoes.forEach((b) => { b.disabled = true; });
  try {
    const blob = await window.Exportar[formato](COLUNAS_EXPORT, exibidasAtuais, (feito, total) => {
      status.textContent = "Gerando… " + feito + " de " + total;
    });
    baixar(blob, nomeArquivoExport() + "." + formato);
    status.textContent = exibidasAtuais.length + " linhas exportadas.";
  } catch (_) {
    status.textContent = "Não foi possível gerar o arquivo.";
  } finally {
    botoes.forEach((b) => { b.disabled = false; });
  }
}
