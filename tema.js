// Aplica o tema escolhido (claro/escuro) antes de a página aparecer, para não piscar.
// Sem escolha salva, vale o tema do sistema (automático).
(function () {
  "use strict";
  try {
    var t = localStorage.getItem("tema");
    if (t === "light" || t === "dark") document.documentElement.setAttribute("data-theme", t);
  } catch (_) { /* sem armazenamento: segue o tema do sistema */ }
})();
