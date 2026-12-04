// Tela Respostas e evidências (fotos e motivos das respostas).
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

const resFiltros = { busca: "", dias: "30", status: "", evidencia: "", pagina: 1 };

let resTotal = 0;

let resPorPagina = 20;

let resPedido = 0;   // descarta respostas atrasadas quando o usuário muda o filtro rápido

let resAbrirOe = null;   // OE a abrir sozinha quando a lista carregar (vindo do Acompanhamento)

function irParaResposta(oe) {
  resFiltros.busca = String(oe); resFiltros.dias = "365"; resFiltros.status = ""; resFiltros.evidencia = ""; resFiltros.pagina = 1;
  $("res-f-busca").value = resFiltros.busca; $("res-f-dias").value = "365";
  $("res-f-status").value = ""; $("res-f-evidencia").value = "";
  resAbrirOe = Number(oe);
  irParaVista("respostas");
}

function limparRespostas() {
  resFiltros.busca = ""; resFiltros.dias = "30"; resFiltros.status = ""; resFiltros.evidencia = ""; resFiltros.pagina = 1;
  resTotal = 0;
  resAbrirOe = null;
  const corpo = $("res-corpo");
  if (corpo) corpo.replaceChildren();
  const d = $("res-dialogo");
  if (d && d.open) d.close();
  $("res-dlg-fotos").replaceChildren();
}

function temEvidencia(r) {
  return r.status === "com_pendencia" ? !!r.motivo_pendencia : (r.qtd_fotos + r.qtd_removidas) > 0;
}

function celulaEvidencia(r) {
  const td = el("td");
  if (r.status === "com_pendencia") {
    td.appendChild(r.motivo_pendencia ? el("span", "ev-ok", "✍️ Motivo informado") : el("span", "ev-sem", "Sem motivo"));
  } else if (r.qtd_fotos > 0) {
    td.appendChild(el("span", "ev-ok", "📷 " + r.qtd_fotos + (r.qtd_fotos > 1 ? " fotos" : " foto")));
  } else if (r.qtd_removidas > 0) {
    td.appendChild(el("span", "muted", "Fotos apagadas (prazo)"));
  } else {
    td.appendChild(el("span", "ev-sem", "Sem evidência"));
  }
  return td;
}

function desenharRespostas(lista) {
  const corpo = $("res-corpo");
  corpo.replaceChildren();
  for (const r of lista) {
    const tr = el("tr", "l-" + (SITUACOES[r.status] ? r.status : "sem_notificacao"));
    const sel = el("td");
    sel.appendChild(el("span", "selo s-" + (SITUACOES[r.status] ? r.status : "sem_notificacao"), SITUACOES[r.status] ? SITUACOES[r.status].rotulo : r.status));
    const acao = el("td");
    const ver = el("button", "secundario", "Ver");
    ver.type = "button";
    ver.setAttribute("aria-label", "Ver evidências da OE " + r.oe_numero);
    ver.addEventListener("click", () => abrirResposta(r));
    acao.appendChild(ver);
    tr.append(
      celula(String(r.oe_numero)),
      celula(txt(r.pdf)),
      celula(txt(r.equipe)),
      sel,
      celula(txt(r.respondido_por_nome)),
      celula(dataCompleta(r.respondido_em)),
      celulaEvidencia(r),
      acao
    );
    corpo.appendChild(tr);
  }
}

function desenharPaginacaoRespostas() {
  const paginas = Math.max(1, Math.ceil(resTotal / resPorPagina));
  $("res-paginacao").hidden = resTotal <= resPorPagina;
  $("res-pag-texto").textContent = "Página " + resFiltros.pagina + " de " + paginas + " (" + resTotal + " respostas)";
  $("res-pag-ant").disabled = resFiltros.pagina <= 1;
  $("res-pag-prox").disabled = resFiltros.pagina >= paginas;
}

async function carregarRespostas() {
  const st = $("res-status");
  const meu = ++resPedido;
  st.textContent = "Carregando…";
  st.className = "envio-status";
  try {
    const { status, dados } = await chamarFuncao("evidencias", {
      acao: "listar", dias: Number(resFiltros.dias), status: resFiltros.status || undefined,
      evidencia: resFiltros.evidencia || undefined, busca: resFiltros.busca || undefined, pagina: resFiltros.pagina,
    });
    if (meu !== resPedido) return;
    if (status === 401) return sair("Sua sessão expirou. Entre novamente.");
    if (status !== 200 || !dados.ok) {
      st.textContent = status === 403 ? "Sua conta não tem permissão para ver as respostas." : "Não foi possível carregar as respostas.";
      st.className = "envio-status erro";
      return;
    }
    resTotal = Number(dados.total) || 0;
    resPorPagina = Number(dados.por_pagina) || 20;
    desenharRespostas(dados.linhas || []);
    desenharPaginacaoRespostas();
    st.textContent = resTotal === 0 ? "Nenhuma resposta neste filtro." : "";
    if (resAbrirOe !== null) {
      const alvo = (dados.linhas || []).find((l) => Number(l.oe_numero) === resAbrirOe);   // a mais recente da OE
      resAbrirOe = null;
      if (alvo) abrirResposta(alvo);
    }
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    st.textContent = "Não foi possível carregar as respostas.";
    st.className = "envio-status erro";
  }
}

// Foto privada: o link temporário é baixado aqui e mostrado como data: (a página só aceita imagens data:)
async function baixarComoDataUrl(url) {
  const resp = await fetch(url);
  if (!resp.ok) throw new Error("foto");
  const blob = await resp.blob();
  return await new Promise((ok, erro) => {
    const leitor = new FileReader();
    leitor.onload = () => ok(String(leitor.result));
    leitor.onerror = () => erro(new Error("foto"));
    leitor.readAsDataURL(blob);
  });
}

async function abrirResposta(r) {
  const dlg = $("res-dialogo");
  $("res-dlg-titulo").textContent = "OE " + r.oe_numero;
  const dados = $("res-dlg-dados");
  dados.replaceChildren();
  const itens = [
    ["Equipamento", txt(r.pdf)], ["Equipe", txt(r.equipe)], ["Município", txt(r.municipio)],
    ["Resposta", SITUACOES[r.status] ? SITUACOES[r.status].rotulo : r.status],
    ["Respondido por", txt(r.respondido_por_nome)], ["Quando", dataCompleta(r.respondido_em)],
  ];
  const desenharItens = (lista) => {
    for (const [t, v] of lista) {
      const d = el("div");
      d.append(el("dt", "", t), el("dd", "", v));
      dados.appendChild(d);
    }
  };
  desenharItens(itens);
  // Demais dados do Único (alimentador, CHI, abrangência...): vêm da vw_painel_app; se a OE não estiver mais lá, ficam de fora
  consultar("/rest/v1/vw_painel_app?select=*&oe_numero=eq." + encodeURIComponent(r.oe_numero) + "&limit=1")
    .then((rows) => {
      if (!rows || !rows[0] || !dlg.open || $("res-dlg-titulo").textContent !== "OE " + r.oe_numero) return;
      const jaMostrados = new Set(["Equipamento (PDF)", "Equipe", "Município"]);
      desenharItens(itensDoUnico(rows[0]).filter(([t]) => !jaMostrados.has(t)));
    })
    .catch(() => { /* só os dados da resposta */ });
  const motivo = $("res-dlg-motivo");
  motivo.hidden = r.status !== "com_pendencia";
  motivo.textContent = r.status === "com_pendencia" ? (r.motivo_pendencia ? "Motivo da pendência: " + r.motivo_pendencia : "O fiscal ainda não informou o motivo da pendência.") : "";
  const fotos = $("res-dlg-fotos");
  fotos.replaceChildren();
  const st = $("res-dlg-status");
  st.className = "envio-status";
  st.textContent = r.status === "com_pendencia" ? "" : "Carregando fotos…";
  if (!dlg.open) dlg.showModal();
  if (r.status === "com_pendencia") return;
  try {
    const { status, dados: d } = await chamarFuncao("evidencias", { acao: "fotos", notificacao_id: r.id });
    if (status !== 200 || !d.ok) throw new Error("fotos");
    const lista = d.resposta.fotos || [];
    if (lista.length === 0) { st.textContent = "Nenhuma foto enviada para esta resposta."; return; }
    st.textContent = "";
    for (const f of lista) {
      const fig = el("figure", "dlg-foto");
      if (f.removido || !f.url) {
        fig.appendChild(el("figcaption", "", f.removido ? "Foto apagada (prazo de guarda de 180 dias)." : "Foto indisponível."));
      } else {
        const img = el("img");
        img.alt = "Evidência da OE " + r.oe_numero;
        img.loading = "lazy";
        img.addEventListener("click", () => fig.classList.toggle("grande"));
        fig.appendChild(img);
        baixarComoDataUrl(f.url).then((u) => { img.src = u; }).catch(() => { img.replaceWith(el("p", "muted", "Não foi possível abrir esta foto.")); });
        fig.appendChild(el("figcaption", "", (f.legenda ? f.legenda + " · " : "") + dataCompleta(f.criado_em)));
      }
      fotos.appendChild(fig);
    }
  } catch (e) {
    st.textContent = "Não foi possível carregar as fotos.";
    st.className = "envio-status erro";
  }
}

function ligarEventosRespostas() {
  let espera = null;
  $("res-f-busca").addEventListener("input", (ev) => {
    clearTimeout(espera);
    espera = setTimeout(() => { resFiltros.busca = ev.target.value; resFiltros.pagina = 1; carregarRespostas(); }, 350);
  });
  for (const [id, chave] of [["res-f-dias", "dias"], ["res-f-status", "status"], ["res-f-evidencia", "evidencia"]]) {
    $(id).addEventListener("change", (ev) => { resFiltros[chave] = ev.target.value; resFiltros.pagina = 1; carregarRespostas(); });
  }
  $("btn-res-limpar").addEventListener("click", () => {
    limparRespostas();
    $("res-f-busca").value = ""; $("res-f-dias").value = "30"; $("res-f-status").value = ""; $("res-f-evidencia").value = "";
    carregarRespostas();
  });
  $("btn-res-atualizar").addEventListener("click", carregarRespostas);
  $("res-pag-ant").addEventListener("click", () => { if (resFiltros.pagina > 1) { resFiltros.pagina--; carregarRespostas(); } });
  $("res-pag-prox").addEventListener("click", () => { resFiltros.pagina++; carregarRespostas(); });
  $("res-dlg-fechar").addEventListener("click", () => $("res-dialogo").close());
  $("res-dialogo").addEventListener("close", () => $("res-dlg-fotos").replaceChildren());
}
