// Menu lateral, abas e rotas (#/pessoas, #/equipes...).
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

const VISTAS = ["acompanhamento", "respostas", "pessoas", "equipes", "horarios", "configuracoes", "diagnostico", "importacoes", "perfil"];

const ROTULO_VISTA = { acompanhamento: "Acompanhamento", respostas: "Respostas", pessoas: "Pessoas", equipes: "Equipes", horarios: "Horários de envio", configuracoes: "Configurações", diagnostico: "Diagnóstico", importacoes: "Importações", perfil: "Meu perfil" };

// A tela vem do endereço (#/pessoas, #/equipes...): F5, "voltar" e links funcionam
function rotaAtual() {
  const nome = location.hash.replace(/^#\/?/, "");
  return VISTAS.includes(nome) ? nome : "acompanhamento";
}

const mqCelular = window.matchMedia("(max-width: 860px)");

const CHAVE_GRUPOS = "menuGruposFechados";

// Telas largas: recolhe/expande a coluna. Celular: abre/fecha a gaveta. Mesmo botão, no topo.
function atualizarBotaoMenu() {
  const classes = $("tela-painel").classList;
  const aberto = mqCelular.matches ? classes.contains("menu-aberto") : !classes.contains("recolhida");
  const b = $("btn-menu");
  b.setAttribute("aria-expanded", String(aberto));
  b.setAttribute("aria-label", aberto ? "Recolher o menu" : "Abrir o menu");
  b.title = aberto ? "Recolher o menu" : "Abrir o menu";
}

function abrirMenu() {
  $("tela-painel").classList.add("menu-aberto");
  $("lateral-fundo").hidden = false;
  atualizarBotaoMenu();
  const atual = document.querySelector("#abas button[aria-current]") || document.querySelector("#abas button[data-vista]");
  if (atual) atual.focus();
}

function fecharMenu() {
  const aberto = $("tela-painel").classList.contains("menu-aberto");
  $("tela-painel").classList.remove("menu-aberto");
  $("lateral-fundo").hidden = true;
  atualizarBotaoMenu();
  return aberto;
}

function aplicarRecolhido(recolhido) {
  $("tela-painel").classList.toggle("recolhida", recolhido);
  if (recolhido) limparBuscaMenu();
  atualizarBotaoMenu();
  try { localStorage.setItem("lateral", recolhido ? "recolhida" : "aberta"); } catch (_) { /* vale só nesta visita */ }
}

function alternarMenu() {
  if (mqCelular.matches) {
    if ($("tela-painel").classList.contains("menu-aberto")) fecharMenu(); else abrirMenu();
  } else {
    aplicarRecolhido(!$("tela-painel").classList.contains("recolhida"));
  }
}

// Grupos recolhíveis (a escolha fica lembrada)
function gruposFechados() {
  try { return JSON.parse(localStorage.getItem(CHAVE_GRUPOS) || "[]"); } catch (_) { return []; }
}

function salvarGruposFechados(lista) {
  try { localStorage.setItem(CHAVE_GRUPOS, JSON.stringify(lista)); } catch (_) { /* vale só nesta visita */ }
}

function aplicarGrupos() {
  const fechados = gruposFechados();
  for (const g of document.querySelectorAll("#abas .grupo")) {
    const f = fechados.includes(g.dataset.grupo);
    g.classList.toggle("fechado", f);
    g.querySelector(".grupo-titulo").setAttribute("aria-expanded", String(!f));
  }
}

function alternarGrupo(g) {
  const fechados = gruposFechados();
  const i = fechados.indexOf(g.dataset.grupo);
  if (i >= 0) fechados.splice(i, 1); else fechados.push(g.dataset.grupo);
  salvarGruposFechados(fechados);
  aplicarGrupos();
}

// Ao navegar para uma tela dentro de um grupo fechado, o grupo abre para ela aparecer
function revelarGrupoDaTela(nome) {
  const b = document.querySelector('#abas button[data-vista="' + nome + '"]');
  const g = b && b.closest(".grupo");
  if (g && g.classList.contains("fechado")) alternarGrupo(g);
}

// Busca de telas (por nome e por palavras-chave, sem diferenciar acento)
function filtrarMenu() {
  const q = normalizar($("menu-busca").value.trim());
  $("abas").classList.toggle("buscando", q !== "");
  let total = 0;
  for (const g of document.querySelectorAll("#abas .grupo")) {
    let alguma = false;
    for (const li of g.querySelectorAll("li")) {
      const b = li.querySelector("button");
      const ok = !q || normalizar(b.textContent + " " + (b.dataset.busca || "")).includes(q);
      li.hidden = !ok;
      if (ok) { alguma = true; total++; }
    }
    g.hidden = !alguma || g.dataset.oculto === "1";
  }
  $("menu-vazio").hidden = !(q && total === 0);
}

function limparBuscaMenu() {
  if ($("menu-busca").value === "") return;
  $("menu-busca").value = "";
  filtrarMenu();
}

function mostrarVista(nome, focar) {
  fecharMenu();
  fecharMenuUsuario();
  $("btn-usuario").classList.toggle("ativo", nome === "perfil" || nome === "configuracoes");
  revelarGrupoDaTela(nome);
  for (const v of VISTAS) $("vista-" + v).hidden = v !== nome;
  for (const b of document.querySelectorAll("#abas button[data-vista]")) {
    if (b.dataset.vista === nome) b.setAttribute("aria-current", "page");
    else b.removeAttribute("aria-current");
  }
  document.title = ROTULO_VISTA[nome] + " - Reincidências DPL";
  if (nome === "pessoas" || nome === "equipes") carregarPessoas();
  if (nome === "respostas") carregarRespostas();
  if (nome === "horarios") carregarJanelas();
  if (nome === "configuracoes") carregarConfig();
  if (nome === "diagnostico") { carregarPessoas(); rodarDiagnostico(); }
  if (nome === "importacoes") carregarImportacoes();
  if (nome === "perfil") carregarPerfil();
  if (focar) {
    const titulo = document.querySelector("#vista-" + nome + " h1");
    if (titulo) titulo.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }
}

function aplicarRota(focar) {
  if ($("tela-painel").hidden) return;
  let nome = rotaAtual();
  if (!ehAdmin && nome !== "acompanhamento" && nome !== "perfil" && !(nome === "respostas" && podeRespostas)) {   // só o administrador vê as outras telas
    nome = "acompanhamento";
    history.replaceState(null, "", "#/acompanhamento");
  }
  mostrarVista(nome, focar);
}

function irParaVista(nome) {
  if (location.hash === "#/" + nome) aplicarRota(true);
  else location.hash = "#/" + nome;   // dispara o hashchange, que mostra a tela
}
