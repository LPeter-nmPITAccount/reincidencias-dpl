// Início: tema, ligação dos eventos da tela e partida da página. É o último arquivo a carregar.
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

function temaAtual() {
  try {
    const t = localStorage.getItem("tema");
    return t === "light" || t === "dark" ? t : "auto";
  } catch (_) { return document.documentElement.getAttribute("data-theme") || "auto"; }
}

function aplicarTema(t) {
  if (t === "auto") document.documentElement.removeAttribute("data-theme");
  else document.documentElement.setAttribute("data-theme", t);
  try {
    if (t === "auto") localStorage.removeItem("tema"); else localStorage.setItem("tema", t);
  } catch (_) { /* vale só nesta visita */ }
  for (const b of document.querySelectorAll(".tema button")) {
    b.setAttribute("aria-pressed", String(b.dataset.tema === t));
  }
}

function ligarEventos() {
  for (const b of document.querySelectorAll(".tema button")) {
    b.addEventListener("click", () => aplicarTema(b.dataset.tema));
  }
  aplicarTema(temaAtual());
  // Janelas (modais): também fecham ao clicar fora delas. Só vale se o clique começou e terminou fora da caixa,
  // para não fechar quando alguém seleciona texto e solta o mouse do lado de fora.
  for (const dlg of document.querySelectorAll("dialog")) {
    let comecouFora = false;
    const fora = (ev) => {
      const r = dlg.getBoundingClientRect();
      return ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom;
    };
    dlg.addEventListener("mousedown", (ev) => { comecouFora = fora(ev); });
    dlg.addEventListener("click", (ev) => { if (comecouFora && fora(ev)) dlg.close(); comecouFora = false; });
  }
  for (const b of document.querySelectorAll("#abas button[data-vista]")) {
    b.addEventListener("click", () => irParaVista(b.dataset.vista));
  }
  window.addEventListener("hashchange", () => aplicarRota(true));
  $("btn-menu").addEventListener("click", alternarMenu);
  $("lateral-fundo").addEventListener("click", fecharMenu);
  mqCelular.addEventListener("change", () => { fecharMenu(); atualizarBotaoMenu(); });
  for (const t of document.querySelectorAll("#abas .grupo-titulo")) {
    t.addEventListener("click", () => alternarGrupo(t.closest(".grupo")));
  }
  aplicarGrupos();
  $("menu-busca").addEventListener("input", filtrarMenu);
  $("menu-busca").addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") {
      ev.preventDefault();
      const primeiro = document.querySelector("#abas li:not([hidden]) button[data-vista]");
      if (primeiro) { irParaVista(primeiro.dataset.vista); limparBuscaMenu(); }
    } else if (ev.key === "Escape" && $("menu-busca").value !== "") {
      ev.stopPropagation();   // o primeiro Esc só limpa a busca
      limparBuscaMenu();
    }
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape" && fecharMenu()) { $("btn-menu").focus(); return; }
    // "/" leva direto à busca de telas (só com o menu à vista e fora de campos de texto)
    const em = ev.target && ev.target.tagName;
    if (ev.key === "/" && !ev.ctrlKey && !ev.metaKey && !ev.altKey && em !== "INPUT" && em !== "TEXTAREA" && em !== "SELECT"
        && !$("lateral").hidden && !$("tela-painel").hidden && !mqCelular.matches && !$("tela-painel").classList.contains("recolhida")) {
      ev.preventDefault();
      $("menu-busca").focus();
    }
  });
  try { aplicarRecolhido(localStorage.getItem("lateral") === "recolhida"); } catch (_) { aplicarRecolhido(false); }
  $("btn-pes-recarregar").addEventListener("click", carregarPessoas);
  $("btn-eq-recarregar").addEventListener("click", carregarPessoas);
  let esperaEq = null;
  $("eq-f-busca").addEventListener("input", (ev) => {
    clearTimeout(esperaEq);
    esperaEq = setTimeout(() => { eqFiltros.busca = ev.target.value; eqPagina = 1; desenharEquipes(); }, 150);
  });
  for (const papel of PAPEIS_VINCULO) {
    $("eq-f-" + papel).addEventListener("change", (ev) => { eqFiltros[papel] = ev.target.value; eqPagina = 1; desenharEquipes(); });
  }
  $("eq-f-tipo").addEventListener("change", (ev) => { eqFiltros.tipo = ev.target.value; eqPagina = 1; desenharEquipes(); });
  $("eq-f-processo").addEventListener("change", (ev) => { eqFiltros.processo = ev.target.value; eqPagina = 1; desenharEquipes(); });
  $("eq-f-inativas").addEventListener("change", (ev) => { eqFiltros.inativas = ev.target.checked; eqPagina = 1; desenharEquipes(); });
  $("btn-eq-limpar").addEventListener("click", () => {
    eqFiltros.busca = ""; eqFiltros.fiscal = ""; eqFiltros.supervisor = ""; eqFiltros.coordenador = ""; eqFiltros.tipo = ""; eqFiltros.processo = ""; eqFiltros.situacao = ""; eqFiltros.inativas = false;
    $("eq-f-busca").value = ""; $("eq-f-inativas").checked = false;
    eqPagina = 1;
    desenharEquipes();
  });
  $("eq-por-pagina").addEventListener("change", (ev) => {
    const n = Number(ev.target.value);
    porPagina = OPCOES_POR_PAGINA.includes(n) ? n : 20;
    guardarPorPagina(porPagina);
    eqPagina = 1;
    desenharEquipes();
  });
  $("btn-eq-passar").addEventListener("click", aoPassarEquipes);
  $("btn-eq-criar").addEventListener("click", aoCriarEquipe);
  $("btn-hor-recarregar").addEventListener("click", carregarJanelas);
  $("btn-hor-nova").addEventListener("click", () => abrirEditorHor(null));
  $("btn-hor-cancelar").addEventListener("click", fecharEditorHor);
  $("btn-hor-remover").addEventListener("click", aoRemoverJanela);
  $("hor-editor").addEventListener("submit", aoSalvarJanela);
  $("alerta-form").addEventListener("submit", aoSalvarAlerta);
  $("btn-alerta-agora").addEventListener("click", aoEnviarAlertaAgora);
  $("btn-cfg-recarregar").addEventListener("click", carregarConfig);
  $("cfg-form").addEventListener("submit", aoSalvarConfig);
  $("btn-cfg-motivo-novo").addEventListener("click", () => abrirEditorMotivo(null));
  $("btn-cfg-motivo-cancelar").addEventListener("click", fecharEditorMotivo);
  $("cfg-motivo-form").addEventListener("submit", aoSalvarMotivo);
  $("btn-diag-rodar").addEventListener("click", rodarDiagnostico);
  $("diag-oe-form").addEventListener("submit", aoInvestigarOE);
  $("btn-diag-msg").addEventListener("click", aoTestarMensagem);
  $("btn-diag-chat").addEventListener("click", aoVerificarChat);
  $("btn-backup").addEventListener("click", aoBaixarBackup);
  ligarEventosPerfil();
  ligarEventosMenuUsuario();
  ligarEventosRecuperacao();
  ligarEventosMfa();
  $("eq-de").addEventListener("change", desarmarPassar);
  $("eq-para").addEventListener("change", desarmarPassar);
  $("btn-pes-nova").addEventListener("click", () => abrirEditorPessoa(null));
  $("btn-pes-cancelar").addEventListener("click", fecharEditorPessoa);
  $("btn-pes-remover-chat").addEventListener("click", aoRemoverCodigo);
  $("btn-pes-desligar-login").addEventListener("click", aoDesligarLogin);
  $("pes-editor").addEventListener("submit", aoSalvarPessoa);
  $("pes-papel").addEventListener("change", ajustarCamposEditor);
  let esperaPes = null;
  $("pes-f-busca").addEventListener("input", (ev) => {
    clearTimeout(esperaPes);
    esperaPes = setTimeout(() => { pesFiltros.busca = ev.target.value; desenharPessoas(); }, 150);
  });
  $("pes-f-papel").addEventListener("change", (ev) => { pesFiltros.papel = ev.target.value; desenharPessoas(); });
  $("pes-f-chat").addEventListener("change", (ev) => { pesFiltros.chat = ev.target.value; desenharPessoas(); });
  $("pes-f-inativos").addEventListener("change", (ev) => { pesFiltros.inativos = ev.target.checked; desenharPessoas(); });
  $("btn-fechar-est").addEventListener("click", fecharEstrutura);
  $("arquivo-estrutura").addEventListener("change", aoEscolherEstrutura);
  $("btn-confirmar-est").addEventListener("click", () => enviarEstrutura(true));
  $("btn-csv").addEventListener("click", () => exportar("csv"));
  $("btn-xlsx").addEventListener("click", () => exportar("xlsx"));
  $("det-dlg-fechar").addEventListener("click", () => $("det-dialogo").close());
  $("btn-fechar-envio").addEventListener("click", fecharEnvio);
  $("arquivo").addEventListener("change", aoEscolherArquivo);
  $("btn-confirmar").addEventListener("click", () => enviar(true));

  $("form-login").addEventListener("submit", aoEnviarLogin);
  $("btn-sair").addEventListener("click", () => sair(""));
  $("btn-sair-sem").addEventListener("click", () => sair(""));
  $("btn-atualizar").addEventListener("click", atualizar);
  ligarEventosRespostas();

  let espera = null;
  $("f-busca").addEventListener("input", (ev) => {
    clearTimeout(espera);
    espera = setTimeout(() => { pagina = 1; filtros.busca = ev.target.value; desenhar(); }, 150);
  });
  $("f-situacao").addEventListener("change", (ev) => { pagina = 1; filtros.situacao = ev.target.value; desenhar(); });
  $("f-fiscal").addEventListener("change", (ev) => { pagina = 1; filtros.fiscal = ev.target.value; desenhar(); });
  $("f-status").addEventListener("change", (ev) => { pagina = 1; filtros.status = ev.target.value; desenhar(); });
  $("f-tipo").addEventListener("change", (ev) => { pagina = 1; filtros.tipo = ev.target.value; desenhar(); });
  $("f-processo").addEventListener("change", (ev) => { pagina = 1; filtros.processo = ev.target.value; desenhar(); });
  $("f-inativas").addEventListener("change", (ev) => { pagina = 1; filtros.inativas = ev.target.checked; desenhar(); });
  $("f-recorrentes").addEventListener("change", (ev) => { pagina = 1; filtros.recorrentes = ev.target.checked; desenhar(); });
  $("f-por-pagina").addEventListener("change", (ev) => {
    const n = Number(ev.target.value);
    porPagina = OPCOES_POR_PAGINA.includes(n) ? n : 20;
    guardarPorPagina(porPagina);
    pagina = 1;
    desenhar();
  });
  $("btn-limpar").addEventListener("click", () => {
    pagina = 1;
    filtros.busca = ""; filtros.situacao = ""; filtros.fiscal = ""; filtros.status = ""; filtros.tipo = ""; filtros.processo = ""; filtros.inativas = false; filtros.recorrentes = false; $("f-recorrentes").checked = false;
    $("f-busca").value = ""; $("f-situacao").value = ""; $("f-fiscal").value = ""; $("f-status").value = ""; $("f-tipo").value = ""; $("f-processo").value = ""; $("f-inativas").checked = false;
    desenhar();
  });
}

async function iniciar() {
  // Link antigo de e-mail do Supabase: o endereço volta com tokens no #. Tira da barra antes de qualquer coisa
  // (a recuperação agora é por código digitado na página, não por link).
  if (/access_token|refresh_token|error_code|type=recovery/.test(location.hash)) history.replaceState(null, "", location.pathname + location.search);
  ligarEventos();
  montarFiltroSituacao();
  sessao = lerSessao();
  if (!sessao) return mostrar("tela-login");
  try {
    await iniciarPainel();
  } catch (_) {
    sair("");
  }
}

iniciar();
