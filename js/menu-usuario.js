// Menu do usuário no rodapé da lateral: Meu perfil, Configurações (admin), tema e Sair.
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

function menuUsuarioAberto() { return !$("menu-usuario").hidden; }

function itensMenuUsuario() {
  return [...document.querySelectorAll("#menu-usuario [role=menuitem], #menu-usuario .tema button")].filter((b) => !b.hidden);
}

function abrirMenuUsuario() {
  $("menu-usuario").hidden = false;
  $("btn-usuario").setAttribute("aria-expanded", "true");
  const itens = itensMenuUsuario();
  if (itens.length) itens[0].focus();
}

function fecharMenuUsuario(devolverFoco) {
  if (!menuUsuarioAberto()) return false;
  $("menu-usuario").hidden = true;
  $("btn-usuario").setAttribute("aria-expanded", "false");
  if (devolverFoco) $("btn-usuario").focus();
  return true;
}

function irPeloMenuUsuario(vista) {
  fecharMenuUsuario(false);
  irParaVista(vista);
}

function ligarEventosMenuUsuario() {
  $("btn-usuario").addEventListener("click", () => { if (menuUsuarioAberto()) fecharMenuUsuario(true); else abrirMenuUsuario(); });
  $("mu-perfil").addEventListener("click", () => irPeloMenuUsuario("perfil"));
  $("mu-config").addEventListener("click", () => irPeloMenuUsuario("configuracoes"));
  $("mu-sair").addEventListener("click", () => { fecharMenuUsuario(false); sair(""); });
  // Clique fora fecha
  document.addEventListener("click", (ev) => {
    if (menuUsuarioAberto() && !$("menu-usuario-area").contains(ev.target)) fecharMenuUsuario(false);
  });
  // Esc fecha e devolve o foco ao botão (em fase de captura, para não fechar também a gaveta do celular)
  document.addEventListener("keydown", (ev) => {
    if (!menuUsuarioAberto()) return;
    if (ev.key === "Escape") { ev.stopPropagation(); fecharMenuUsuario(true); return; }
    if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp" && ev.key !== "Home" && ev.key !== "End") return;
    const itens = itensMenuUsuario();
    if (!itens.length) return;
    ev.preventDefault();
    const i = itens.indexOf(document.activeElement);
    let j = i;
    if (ev.key === "ArrowDown") j = i < 0 ? 0 : (i + 1) % itens.length;
    else if (ev.key === "ArrowUp") j = i <= 0 ? itens.length - 1 : i - 1;
    else if (ev.key === "Home") j = 0;
    else j = itens.length - 1;
    itens[j].focus();
  }, true);
  // Tab para fora do menu também fecha
  $("menu-usuario-area").addEventListener("focusout", (ev) => {
    if (menuUsuarioAberto() && ev.relatedTarget && !$("menu-usuario-area").contains(ev.relatedTarget)) fecharMenuUsuario(false);
  });
}
