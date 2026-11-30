// Página de acompanhamento das reincidências.
// Sem bibliotecas externas: fala direto com o Supabase por fetch.
// Segurança: todos os dados vão para a tela como TEXTO (textContent), nunca como HTML.
(function () {
  "use strict";

  const CFG = window.APP_CONFIG;
  const $ = (id) => document.getElementById(id);

  // ---------- Situações ----------
  const SITUACOES = {
    nao_respondido: { rotulo: "Sem resposta", ordem: 0 },
    enviado: { rotulo: "Aguardando resposta", ordem: 1 },
    sem_notificacao: { rotulo: "Sem envio", ordem: 2 },
    com_pendencia: { rotulo: "Com pendência", ordem: 3 },
    resolvido: { rotulo: "Resolvido", ordem: 4 },
    improcedente: { rotulo: "Improcedente", ordem: 5 },
  };
  const ROTULO_MOTIVO = { inicial: "inicial", reenvio: "reenvio", escalonamento: "escalonamento" };

  // ---------- Estado ----------
  let sessao = null;          // { access_token, refresh_token, expires_at, user_id }
  let linhas = [];            // linhas da vw_painel_app
  let ordem = { chave: "situacao", direcao: 1 };
  const filtros = { busca: "", situacao: "", fiscal: "", inativas: false };
  let temporizador = null;

  // ---------- Armazenamento da sessão (some ao fechar a aba) ----------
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

  // ---------- Chamadas ao Supabase ----------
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

  async function chamarAuth(grant, corpo) {
    const resp = await fetch(CFG.SUPABASE_URL + "/auth/v1/token?grant_type=" + grant, {
      method: "POST",
      headers: { apikey: CFG.SUPABASE_KEY, "Content-Type": "application/json" },
      body: JSON.stringify(corpo),
    });
    if (!resp.ok) throw new Error("auth");
    return resp.json();
  }

  async function garantirSessao() {
    if (!sessao) throw new Error("sem-sessao");
    if (sessao.expires_at - agora() > 60) return;
    try {
      guardarTokens(await chamarAuth("refresh_token", { refresh_token: sessao.refresh_token }));
    } catch (_) {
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

  // ---------- Telas ----------
  function mostrar(qual) {
    for (const id of ["tela-login", "tela-sem-permissao", "tela-painel"]) $(id).hidden = id !== qual;
  }

  function sair(mensagem) {
    sessao = null;
    linhas = [];
    salvarSessao();
    if (temporizador) { clearInterval(temporizador); temporizador = null; }
    $("senha").value = "";
    mostrarErroLogin(mensagem || "");
    mostrar("tela-login");
  }

  function mostrarErroLogin(texto) {
    const el = $("erro-login");
    el.textContent = texto;
    el.hidden = !texto;
  }

  // ---------- Login ----------
  async function aoEnviarLogin(ev) {
    ev.preventDefault();
    const btn = $("btn-entrar");
    btn.disabled = true;
    mostrarErroLogin("");
    try {
      const d = await chamarAuth("password", { email: $("email").value.trim(), password: $("senha").value });
      guardarTokens(d);
      $("senha").value = "";
      await iniciarPainel();
    } catch (_) {
      // Mensagem única, sem dizer se foi o e-mail ou a senha
      mostrarErroLogin("E-mail ou senha incorretos.");
      sessao = null;
      salvarSessao();
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Quem sou eu / permissão ----------
  async function carregarEu() {
    const r = await consultar(
      "/rest/v1/pessoas?select=nome,ativo,papeis(nome,ve_painel)&auth_user_id=eq." + encodeURIComponent(sessao.user_id)
    );
    return r && r[0] ? r[0] : null;
  }

  async function iniciarPainel() {
    let eu = null;
    try {
      eu = await carregarEu();
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      throw e;
    }
    const papel = eu && (Array.isArray(eu.papeis) ? eu.papeis[0] : eu.papeis);
    if (!eu || !eu.ativo || !papel || !papel.ve_painel) {
      $("msg-sem-permissao").textContent = "Sua conta não tem acesso ao painel. Fale com o administrador.";
      mostrar("tela-sem-permissao");
      return;
    }
    $("usuario").textContent = eu.nome + " (" + papel.nome + ")";
    mostrar("tela-painel");
    await atualizar();
    if (temporizador) clearInterval(temporizador);
    temporizador = setInterval(() => {
      if (document.visibilityState === "visible") atualizar();
    }, 60000);
  }

  // ---------- Dados ----------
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
      desenhar();
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      $("atualizado").textContent = "Não foi possível atualizar agora.";
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Formatação ----------
  const FUSO = "America/Fortaleza";
  const fmtDataHora = new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit",
  });
  const fmtHora = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", minute: "2-digit" });
  function dataHora(iso) { return iso ? fmtDataHora.format(new Date(iso)) : "-"; }
  function hora(iso) { return fmtHora.format(new Date(iso)); }
  function txt(v) { return v === null || v === undefined || v === "" ? "-" : String(v); }
  function normalizar(s) {
    return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
  }

  // ---------- Filtros ----------
  function linhasVisiveisSemSituacao() {
    const q = normalizar(filtros.busca);
    return linhas.filter((r) => {
      if (!filtros.inativas && r.ativa === false) return false;
      if (filtros.fiscal === "__sem__") { if (r.fiscal) return false; }
      else if (filtros.fiscal && r.fiscal !== filtros.fiscal) return false;
      if (q) {
        const alvo = normalizar([r.oe_numero, r.municipio, r.conjunto, r.equipe].join(" "));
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

  function opcao(valor, rotulo) {
    const o = document.createElement("option");
    o.value = valor;
    o.textContent = rotulo;
    return o;
  }

  function montarFiltroSituacao() {
    const sel = $("f-situacao");
    sel.replaceChildren(opcao("", "Todas as situações"));
    for (const [k, v] of Object.entries(SITUACOES).sort((a, b) => a[1].ordem - b[1].ordem)) sel.appendChild(opcao(k, v.rotulo));
  }

  // ---------- Ordenação ----------
  const COLUNAS = [
    { chave: "oe_numero", titulo: "OE", num: true },
    { chave: "municipio", titulo: "Município" },
    { chave: "equipe", titulo: "Equipe" },
    { chave: "fiscal", titulo: "Fiscal" },
    { chave: "r90", titulo: "Reincidências 7d / 30d / 90d" },
    { chave: "clts", titulo: "Clientes", num: true },
    { chave: "situacao", titulo: "Situação" },
    { chave: "ultimo_envio", titulo: "Último envio" },
    { chave: "respondido_em", titulo: "Resposta" },
    { chave: "qtd_envios", titulo: "Envios", num: true },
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

  // ---------- Desenho ----------
  function el(tag, classe, texto) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto !== undefined) e.textContent = texto;
    return e;
  }

  function desenharResumo(base) {
    const cont = $("resumo");
    const contagem = {};
    for (const r of base) contagem[r.situacao] = (contagem[r.situacao] || 0) + 1;
    cont.replaceChildren();
    const itens = [["", "Todas", base.length]]
      .concat(Object.entries(SITUACOES).sort((a, b) => a[1].ordem - b[1].ordem).map(([k, v]) => [k, v.rotulo, contagem[k] || 0]));
    for (const [chave, rotulo, n] of itens) {
      const b = el("button");
      b.type = "button";
      b.setAttribute("aria-pressed", String(filtros.situacao === chave));
      b.append(el("span", "num", String(n)), el("span", "rot", rotulo));
      b.addEventListener("click", () => {
        filtros.situacao = filtros.situacao === chave ? "" : chave;
        $("f-situacao").value = filtros.situacao;
        desenhar();
      });
      cont.appendChild(b);
    }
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
        ordem = ordem.chave === c.chave ? { chave: c.chave, direcao: -ordem.direcao } : { chave: c.chave, direcao: 1 };
        desenhar();
      });
      th.appendChild(b);
      tr.appendChild(th);
    }
  }

  function celula(texto, classe) { return el("td", classe || "", texto); }

  function desenharLinha(r) {
    const tr = el("tr", r.ativa === false ? "inativa" : "");

    const tdOe = el("td");
    tdOe.append(el("strong", "", txt(r.oe_numero) + (r.oe_sufixo ? " (" + r.oe_sufixo + ")" : "")));
    if (r.ativa === false) tdOe.append(el("span", "tag-inativa", "fora do top"));
    tr.appendChild(tdOe);

    tr.append(
      celula(txt(r.municipio)),
      celula(txt(r.equipe)),
      celula(r.fiscal ? r.fiscal : "Sem fiscal cadastrado")
    );
    tr.appendChild(celula(`${r.r07} / ${r.r30} / ${r.r90}`));
    tr.appendChild(celula(txt(r.clts), "num"));

    const tdSit = el("td");
    const info = SITUACOES[r.situacao] || { rotulo: r.situacao };
    tdSit.appendChild(el("span", "selo s-" + (SITUACOES[r.situacao] ? r.situacao : "sem_notificacao"), info.rotulo));
    if (r.ultimo_motivo && r.situacao !== "resolvido" && r.situacao !== "improcedente" && r.situacao !== "com_pendencia") {
      tdSit.append(el("div", "muted", ROTULO_MOTIVO[r.ultimo_motivo] || r.ultimo_motivo));
    }
    tr.appendChild(tdSit);

    tr.appendChild(celula(dataHora(r.ultimo_envio)));
    tr.appendChild(celula(r.respondido_em ? dataHora(r.respondido_em) + (r.respondido_por_nome ? " · " + r.respondido_por_nome : "") : "-"));
    tr.appendChild(celula(String(r.qtd_envios || 0), "num"));
    return tr;
  }

  function desenhar() {
    const base = linhasVisiveisSemSituacao();
    desenharResumo(base);
    desenharCabecalho();

    const exibidas = (filtros.situacao ? base.filter((r) => r.situacao === filtros.situacao) : base).slice().sort(comparar);

    const corpo = $("corpo");
    corpo.replaceChildren();
    const frag = document.createDocumentFragment();
    for (const r of exibidas) frag.appendChild(desenharLinha(r));
    corpo.appendChild(frag);

    $("vazio").hidden = exibidas.length > 0;
    $("tabela").hidden = exibidas.length === 0;
    $("contagem").textContent = "Mostrando " + exibidas.length + " de " + linhas.length + " ocorrências";
  }

  // ---------- Início ----------
  function ligarEventos() {
    $("form-login").addEventListener("submit", aoEnviarLogin);
    $("btn-sair").addEventListener("click", () => sair(""));
    $("btn-sair-sem").addEventListener("click", () => sair(""));
    $("btn-atualizar").addEventListener("click", atualizar);

    let espera = null;
    $("f-busca").addEventListener("input", (ev) => {
      clearTimeout(espera);
      espera = setTimeout(() => { filtros.busca = ev.target.value; desenhar(); }, 150);
    });
    $("f-situacao").addEventListener("change", (ev) => { filtros.situacao = ev.target.value; desenhar(); });
    $("f-fiscal").addEventListener("change", (ev) => { filtros.fiscal = ev.target.value; desenhar(); });
    $("f-inativas").addEventListener("change", (ev) => { filtros.inativas = ev.target.checked; desenhar(); });
  }

  async function iniciar() {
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
})();
