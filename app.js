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
  const filtros = { busca: "", situacao: "", fiscal: "", status: "", tipo: "", processo: "", inativas: false };
  let temporizador = null;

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
    fecharEnvio();
    fecharEstrutura();
    limparPessoas();
    if (temporizador) { clearInterval(temporizador); temporizador = null; }
    $("senha").value = "";
    mostrarErroLogin(mensagem || "");
    mostrar("tela-login");
    ehAdmin = false;
    podeRespostas = false;
    limparRespostas();
    document.title = "Reincidências DPL";
    if (!mensagem) history.replaceState(null, "", location.pathname + location.search);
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
      "/rest/v1/pessoas?select=nome,ativo,papeis(nome,ve_painel,pode_subir_arquivo)&auth_user_id=eq." + encodeURIComponent(sessao.user_id)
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
    $("saudacao").textContent = saudacao(eu.nome);
    ehAdmin = !!papel.pode_subir_arquivo;
    // Coordenador, gerente e supervisor também veem a aba Respostas (o supervisor, só das equipes dele)
    podeRespostas = ehAdmin || PAPEIS_RESPOSTAS.includes(papel.nome);
    const menuVisivel = ehAdmin || podeRespostas;
    for (const g of document.querySelectorAll("#abas .grupo")) g.dataset.oculto = !ehAdmin && g.dataset.grupo !== "operacao" ? "1" : "";
    filtrarMenu();
    $("lateral").hidden = !menuVisivel;
    $("btn-menu").hidden = !menuVisivel;
    if (!menuVisivel) fecharMenu();
    mostrar("tela-painel");
    aplicarRota(false);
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

  // "Bom dia, Pedin! 👋" (pela hora de Fortaleza)
  function saudacao(nome) {
    const h = Number(new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Fortaleza", hour: "2-digit", hour12: false }).format(new Date())) % 24;
    const periodo = h < 12 ? "Bom dia" : h < 18 ? "Boa tarde" : "Boa noite";
    const primeiro = String(nome || "").trim().split(/\s+/)[0] || "";
    const bonito = primeiro ? primeiro.charAt(0).toUpperCase() + primeiro.slice(1).toLowerCase() : "";
    return periodo + (bonito ? ", " + bonito : "") + "! 👋";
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

  // ---------- Desenho ----------
  function el(tag, classe, texto) {
    const e = document.createElement(tag);
    if (classe) e.className = classe;
    if (texto !== undefined) e.textContent = texto;
    return e;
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

  function celula(texto, classe) { return el("td", classe || "", texto); }

  function desenharLinha(r) {
    const respondida = r.situacao === "resolvido" || r.situacao === "com_pendencia" || r.situacao === "improcedente";
    const tr = el("tr", "clicavel l-" + (SITUACOES[r.situacao] ? r.situacao : "sem_notificacao") + (r.ativa === false ? " inativa" : ""));

    const tdOe = el("td");
    tdOe.append(el("strong", "", txt(r.oe_numero) + (r.oe_sufixo ? " (" + r.oe_sufixo + ")" : "")));
    if (r.ativa === false) tdOe.append(el("span", "tag-inativa", "encerrada no Único"));
    tr.appendChild(tdOe);
    tr.appendChild(celula(txt(r.pdf)));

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
      ["Equipamento", txt(r.pdf)], ["Equipe", r.equipe ? r.equipe : "Sem equipe"], ["Município", txt(r.municipio)],
      ["Tipo", txt(r.tipo_equipe)], ["Processo", txt(r.processo_equipe)], ["Status no Único", txt(r.status_origem)],
      ["Fiscal", !r.equipe ? "Aguarda equipe" : (r.fiscal ? r.fiscal : "Sem fiscal cadastrado")],
      ["Clientes", txt(r.clts)],
      ["Reincidências", "7d " + (r.r07 || 0) + " · 30d " + (r.r30 || 0) + " · 90d " + (r.r90 || 0)],
      ["Situação", info.rotulo],
      ["Último envio", r.ultimo_envio ? dataCompleta(r.ultimo_envio) : "-"], ["Envios", String(r.qtd_envios || 0)],
      ["Respondido em", r.respondido_em ? dataCompleta(r.respondido_em) : "-"],
      ["Respondido por", txt(r.respondido_por_nome)],
    ];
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

  // ---------- Exportar a tabela (CSV / Excel) ----------
  // Exporta exatamente o que está na tela (com os filtros e a ordem atuais).
  let exibidasAtuais = [];
  const fmtCompleta = new Intl.DateTimeFormat("pt-BR", {
    timeZone: FUSO, day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit",
  });
  const dataCompleta = (iso) => (iso ? fmtCompleta.format(new Date(iso)).replace(", ", " ") : "");
  const num = (v) => (typeof v === "number" ? v : null);

  const COLUNAS_EXPORT = [
    { titulo: "OE", valor: (r) => r.oe_numero, largura: 10 },
    { titulo: "Sufixo da OE", valor: (r) => r.oe_sufixo, largura: 12 },
    { titulo: "Equipamento", valor: (r) => r.pdf, largura: 18 },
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

  // ---------- Envio do arquivo do Único ----------
  // O xlsx é lido aqui no navegador; só estas colunas seguem para o servidor.
  const COLUNAS_ENVIO = new Set([
    "OE", "REGIONAL", "SECCIONAL", "MUNICIPIO", "CONJUNTO", "EQUIPE", "STATUS", "ESTADO", "DATA",
    "ABRG", "PDF", "AL", "NRS", "CLTS", "CHI", "TTOTAL", "TSTATUS", "NEQ", "TFS", "R07", "R30", "R90",
  ]);
  const MAX_ARQUIVO = 10 * 1024 * 1024;
  const MAX_LINHAS_ENVIO = 5000;
  const MAX_CORPO = 1900000;

  let pendente = null;        // { nome, linhas } lido e aguardando confirmação
  let podeConfirmar = false;

  function chaveColuna(k) {
    return String(k).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/[^A-Z0-9]/g, "");
  }

  function reduzirColunas(brutas) {
    return brutas.map((l) => {
      const o = {};
      for (const [k, v] of Object.entries(l)) if (COLUNAS_ENVIO.has(chaveColuna(k))) o[k] = v;
      return o;
    });
  }

  function statusEnvio(texto, erro) {
    const p = $("envio-status");
    p.textContent = texto || "";
    p.className = "envio-status" + (erro ? " erro" : "");
  }

  function limparPrevia() {
    $("envio-previa").replaceChildren();
    $("envio-previa").hidden = true;
    $("envio-semfiscal").hidden = true;
    $("envio-semfiscal-lista").textContent = "";
    $("envio-ignoradas").hidden = true;
    $("envio-ignoradas-texto").textContent = "";
    $("envio-ignoradas-tabela").replaceChildren();
    $("envio-ignoradas-nota").textContent = "";
    podeConfirmar = false;
    $("btn-confirmar").disabled = true;
  }

  function fecharEnvio() {
    pendente = null;
    limparPrevia();
    statusEnvio("");
    $("arquivo").value = "";
    $("arquivo").disabled = false;
  }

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

  function mensagemErroEnvio(status, dados, tipo) {
    if (status === 403) return "Sua conta não tem permissão para enviar arquivos.";
    if (status === 409) return "Este arquivo (mesmo conteúdo) já foi importado.";
    if (status === 413) return "Arquivo grande demais para enviar.";
    if (status === 422 && Array.isArray(dados.faltando)) {
      return "O arquivo não tem as colunas esperadas: " + dados.faltando.join(", ") + ".";
    }
    if (status === 422) {
      return tipo === "estrutura"
        ? "O arquivo não parece ser a estrutura esperada (Total Consolidado)."
        : "O arquivo não parece ser o export esperado do Único.";
    }
    return "Não foi possível importar agora. Tente de novo.";
  }

  async function aoEscolherArquivo(ev) {
    const arq = ev.target.files && ev.target.files[0];
    pendente = null;
    limparPrevia();
    if (!arq) return statusEnvio("");
    if (!/\.xlsx$/i.test(arq.name)) return statusEnvio("Escolha um arquivo .xlsx.", true);
    if (arq.size > MAX_ARQUIVO) return statusEnvio("Arquivo grande demais (máximo 10 MB).", true);

    statusEnvio("Lendo o arquivo…");
    let reduzidas;
    try {
      reduzidas = reduzirColunas(await window.LerXlsx.ler(await arq.arrayBuffer()));
    } catch (_) {
      return statusEnvio("Não consegui ler este arquivo. Confirme que é o export .xlsx do Único, sem alterações.", true);
    }
    if (reduzidas.length === 0) return statusEnvio("Não encontrei linhas de ocorrência neste arquivo.", true);
    if (reduzidas.length > MAX_LINHAS_ENVIO) return statusEnvio("O arquivo tem linhas demais (máximo " + MAX_LINHAS_ENVIO + ").", true);
    if (JSON.stringify(reduzidas).length > MAX_CORPO) return statusEnvio("Arquivo grande demais para enviar.", true);

    pendente = { nome: arq.name.slice(0, 200), linhas: reduzidas };
    statusEnvio("Arquivo lido (" + reduzidas.length + " linhas). Conferindo com o servidor…");
    await enviar(false);
  }

  async function enviar(confirmar) {
    if (!pendente) return;
    $("btn-confirmar").disabled = true;
    $("arquivo").disabled = true;
    try {
      const { status, dados } = await chamarFuncao("importar-ocorrencias", {
        arquivo_nome: pendente.nome, confirmar, linhas: pendente.linhas,
      });
      if (status === 401) return sair("Sua sessão expirou. Entre novamente.");
      if (status !== 200) {
        if (status === 409 || status === 403) podeConfirmar = false; // repetir não adianta
        return statusEnvio(mensagemErroEnvio(status, dados), true);
      }
      if (confirmar) await concluirEnvio(dados);
      else mostrarPrevia(dados);
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      statusEnvio("Não foi possível falar com o servidor. Se continuar assim, o administrador precisa conferir a configuração de origem (ALLOWED_ORIGIN).", true);
    } finally {
      $("arquivo").disabled = false;
      $("btn-confirmar").disabled = !(pendente && podeConfirmar);
    }
  }

  function itemPrevia(rotulo, valor) {
    const d = el("div");
    d.append(el("dt", "", rotulo), el("dd", "", String(valor)));
    return d;
  }

  function mostrarPrevia(d) {
    const dl = $("envio-previa");
    dl.replaceChildren(
      itemPrevia("Ocorrências no arquivo", d.total_linhas),
      itemPrevia("Reincidentes", d.total_reincidentes),
      itemPrevia("Linhas ignoradas", d.rejeitadas),
      itemPrevia("Reincidentes sem equipe", d.reincidentes_sem_equipe)
    );
    dl.hidden = false;

    // Por que linhas foram ignoradas (só mostra quando há algo a explicar)
    const partes = [];
    if (d.rejeitadas > 0) {
      const ex = Array.isArray(d.rejeitadas_exemplos) ? d.rejeitadas_exemplos : [];
      let t = d.rejeitadas + (d.rejeitadas === 1 ? " linha ignorada" : " linhas ignoradas") +
        ": a coluna OE não tem um número de ocorrência válido (linha em branco, total ou rodapé do export).";
      if (d.rejeitadas_oe_vazia > 0) t += " Com OE vazia: " + d.rejeitadas_oe_vazia + ".";
      if (ex.length > 0) t += " Valores encontrados: " + ex.map((x) => "“" + x + "”").join(", ") + ".";
      partes.push(t);
    }
    if (d.repetidas > 0) {
      partes.push(d.repetidas + (d.repetidas === 1 ? " OE aparece repetida" : " OEs aparecem repetidas") +
        " no arquivo; vale a última linha de cada uma.");
    }
    $("envio-ignoradas").hidden = partes.length === 0;
    $("envio-ignoradas-texto").textContent = partes.join(" ");

    // As linhas ignoradas, inteiras, para o administrador decidir se segue ou corrige o arquivo
    const tab = $("envio-ignoradas-tabela");
    tab.replaceChildren();
    const lin = Array.isArray(d.rejeitadas_linhas) ? d.rejeitadas_linhas : [];
    if (lin.length > 0) {
      const cols = [];
      for (const l of lin) for (const c of Object.keys(l)) if (!cols.includes(c)) cols.push(c);
      const t = el("table", "tabela-previa");
      const cab = el("tr");
      for (const c of cols) cab.append(el("th", "", c));
      t.append(cab);
      for (const l of lin) {
        const tr = el("tr");
        for (const c of cols) tr.append(el("td", "", l[c] === undefined || l[c] === "" ? "(vazio)" : l[c]));
        t.append(tr);
      }
      tab.append(t);
    }
    const rep = Array.isArray(d.repetidas_oes) && d.repetidas_oes.length > 0
      ? " OEs repetidas: " + d.repetidas_oes.join(", ") + (d.repetidas > d.repetidas_oes.length ? " e outras." : ".")
      : "";
    $("envio-ignoradas-nota").textContent = d.rejeitadas > 0
      ? "Linhas sem número de OE não podem ser gravadas (a OE identifica a ocorrência). Se alguma delas deveria entrar, corrija o arquivo e envie de novo; se pode ficar de fora, confirme a importação." +
        (d.rejeitadas > lin.length ? " Mostrando as " + lin.length + " primeiras de " + d.rejeitadas + "." : "") + rep
      : rep.trim();

    const semFiscal = Array.isArray(d.equipes_reincidentes_sem_fiscal) ? d.equipes_reincidentes_sem_fiscal : [];
    $("envio-semfiscal").hidden = semFiscal.length === 0;
    $("envio-semfiscal-lista").textContent = semFiscal.join(", ");

    if (d.ja_importado) {
      podeConfirmar = false;
      statusEnvio("Este arquivo (mesmo conteúdo) já foi importado antes. Não é preciso importar de novo.", true);
    } else {
      podeConfirmar = true;
      statusEnvio("Confira os números e clique em “Confirmar importação”. Nada foi gravado ainda.");
    }
  }

  async function concluirEnvio(d) {
    pendente = null;
    podeConfirmar = false;
    $("arquivo").value = "";
    statusEnvio(
      "Importação concluída: " + d.total_linhas + " ocorrências (" + d.novas + " novas, " + d.atualizadas +
      " atualizadas), " + d.total_reincidentes + " reincidentes e " + d.inativadas + " encerradas no Único (não vieram no arquivo)."
    );
    carregarImportacoes();
    await atualizar();
  }

  // ---------- Envio da estrutura (Total Consolidado) ----------
  let estPendente = null;       // { linhas, resumo } montado no navegador, aguardando confirmação
  let estPodeConfirmar = false;

  function statusEst(texto, erro) {
    const p = $("est-status");
    p.textContent = texto || "";
    p.className = "envio-status" + (erro ? " erro" : "");
  }

  function limparPreviaEst() {
    $("est-previa").replaceChildren();
    $("est-previa").hidden = true;
    $("est-semfiscal").hidden = true;
    $("est-semfiscal-lista").textContent = "";
    estPodeConfirmar = false;
    $("btn-confirmar-est").disabled = true;
  }

  function fecharEstrutura() {
    estPendente = null;
    limparPreviaEst();
    statusEst("");
    $("arquivo-estrutura").value = "";
    $("arquivo-estrutura").disabled = false;
  }

  async function aoEscolherEstrutura(ev) {
    const arq = ev.target.files && ev.target.files[0];
    estPendente = null;
    limparPreviaEst();
    if (!arq) return statusEst("");
    if (!/\.xlsx$/i.test(arq.name)) return statusEst("Escolha um arquivo .xlsx.", true);
    if (arq.size > MAX_ARQUIVO) return statusEst("Arquivo grande demais (máximo 10 MB).", true);

    statusEst("Lendo o arquivo…");
    let r;
    try {
      const brutas = await window.LerXlsx.ler(await arq.arrayBuffer(), { cabecalho: "prefixo" });
      r = window.Estrutura.gerar(brutas);
    } catch (e) {
      if (String(e.message).startsWith("colunas:")) {
        return statusEst("Não achei a coluna “prefixo”. Confirme que é o Total Consolidado.", true);
      }
      return statusEst("Não consegui ler este arquivo. Confirme que é o Total Consolidado (.xlsx), sem alterações.", true);
    }
    if (r.equipes.length === 0) return statusEst("Nenhuma equipe com prefixo válido neste arquivo.", true);

    estPendente = { linhas: r.equipes, resumo: r.resumo };
    statusEst("Arquivo lido: " + r.equipes.length + " equipes. Conferindo com o servidor…");
    await enviarEstrutura(false);
  }

  async function enviarEstrutura(confirmar) {
    if (!estPendente) return;
    $("btn-confirmar-est").disabled = true;
    $("arquivo-estrutura").disabled = true;
    try {
      const { status, dados } = await chamarFuncao("importar-estrutura", { confirmar, linhas: estPendente.linhas });
      if (status === 401) return sair("Sua sessão expirou. Entre novamente.");
      if (status !== 200) {
        if (status === 403) estPodeConfirmar = false;
        return statusEst(mensagemErroEnvio(status, dados, "estrutura"), true);
      }
      if (confirmar) await concluirEstrutura(dados);
      else mostrarPreviaEst(dados);
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      statusEst("Não foi possível falar com o servidor. Se continuar assim, o administrador precisa conferir a configuração de origem (ALLOWED_ORIGIN) e a função importar-estrutura.", true);
    } finally {
      $("arquivo-estrutura").disabled = false;
      $("btn-confirmar-est").disabled = !(estPendente && estPodeConfirmar);
    }
  }

  function mostrarPreviaEst(d) {
    const dl = $("est-previa");
    dl.replaceChildren(
      itemPrevia("Equipes", d.equipes),
      itemPrevia("Equipes novas", d.equipes_novas),
      itemPrevia("Fiscais", d.fiscais_distintos),
      itemPrevia("Fiscais novos", d.fiscais_novos),
      itemPrevia("Supervisores", d.supervisores_distintos),
      itemPrevia("Coordenadores", d.coordenadores_distintos),
      itemPrevia("Linhas fora do padrão (ignoradas)", estPendente.resumo.ignoradas),
      itemPrevia("Vínculos editados na mão (preservados)", d.vinculos_manuais || 0)
    );
    dl.hidden = false;

    const semFiscal = Array.isArray(d.equipes_sem_fiscal) ? d.equipes_sem_fiscal : [];
    $("est-semfiscal").hidden = semFiscal.length === 0;
    $("est-semfiscal-lista").textContent = semFiscal.join(", ");

    estPodeConfirmar = true;
    statusEst("Confira os números e clique em “Confirmar importação”. Nada foi gravado ainda.");
  }

  async function concluirEstrutura(d) {
    estPendente = null;
    estPodeConfirmar = false;
    $("arquivo-estrutura").value = "";
    let msg = "Estrutura importada: " + d.equipes + " equipes e " + d.vinculos + " vínculos (fiscal/supervisor/coordenador).";
    if (d.preservados > 0) msg += " " + d.preservados + " vínculo(s) editados na mão foram preservados.";
    if (d.sem_pessoa > 0) msg += " Atenção: " + d.sem_pessoa + " matrícula(s) já pertencem a pessoa de outro papel e não foram vinculadas.";
    statusEst(msg);
    await atualizar();
  }

  // ---------- Abas e tela de Pessoas (só administrador) ----------
  const VISTAS = ["acompanhamento", "respostas", "pessoas", "equipes", "horarios", "diagnostico", "importacoes"];
  const PAPEIS_GERENCIAVEIS = ["fiscal", "supervisor", "coordenador", "gerente"];
  const ORDEM_PAPEL = { fiscal: 0, supervisor: 1, coordenador: 2, gerente: 3 };
  const ROTULO_PAPEL = { fiscal: "Fiscal", supervisor: "Supervisor", coordenador: "Coordenador", gerente: "Gerente" };
  // Cores das lâmpadas reaproveitadas das situações: verde = ok, âmbar = teste, vermelho = sem código
  const LAMPADA_CHAT = { ok: "resolvido", teste: "enviado", sem: "nao_respondido" };

  let ehAdmin = false;
  let podeRespostas = false;
  const PAPEIS_RESPOSTAS = ["administrador", "gerente", "coordenador", "supervisor"];
  let pessoasDados = [];
  let equipesDados = [];
  let pesEditando = null;        // pessoa em edição (null = nova)
  let pesDesligarArmado = null;  // temporizador do "clique de novo" ao desligar o login
  let pesRemoverArmado = null;   // temporizador do "clique de novo para confirmar"
  const pesFiltros = { busca: "", papel: "", chat: "", inativos: false };

  const recebeCard = (p) => p.papel === "fiscal" || p.papel === "supervisor";

  const ROTULO_VISTA = { acompanhamento: "Acompanhamento", respostas: "Respostas", pessoas: "Pessoas", equipes: "Equipes", horarios: "Horários de envio", diagnostico: "Diagnóstico", importacoes: "Importações" };

  // A tela vem do endereço (#/pessoas, #/equipes...): F5, "voltar" e links funcionam
  function rotaAtual() {
    const nome = location.hash.replace(/^#\/?/, "");
    return VISTAS.includes(nome) ? nome : "acompanhamento";
  }

  // ----- Menu lateral: botão único no topo, grupos recolhíveis e busca -----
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
    if (nome === "diagnostico") { carregarPessoas(); rodarDiagnostico(); }
    if (nome === "importacoes") carregarImportacoes();
    if (focar) {
      const titulo = document.querySelector("#vista-" + nome + " h1");
      if (titulo) titulo.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    }
  }

  function aplicarRota(focar) {
    if ($("tela-painel").hidden) return;
    let nome = rotaAtual();
    if (!ehAdmin && nome !== "acompanhamento" && !(nome === "respostas" && podeRespostas)) {   // só o administrador vê as outras telas
      nome = "acompanhamento";
      history.replaceState(null, "", "#/acompanhamento");
    }
    mostrarVista(nome, focar);
  }

  function irParaVista(nome) {
    if (location.hash === "#/" + nome) aplicarRota(true);
    else location.hash = "#/" + nome;   // dispara o hashchange, que mostra a tela
  }


  // ---------- Respostas e evidências (coordenador, gerente, supervisor e administrador) ----------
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
    for (const [t, v] of itens) {
      const d = el("div");
      d.append(el("dt", "", t), el("dd", "", v));
      dados.appendChild(d);
    }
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

  async function carregarImportacoes() {
    const st = $("imp-status");
    st.textContent = "Carregando…";
    st.className = "envio-status";
    try {
      const lista = await consultar("/rest/v1/importacoes?select=arquivo_nome,total_linhas,total_reincidentes,criado_em,pessoas(nome)&order=criado_em.desc&limit=10");
      const corpo = $("imp-corpo");
      corpo.replaceChildren();
      for (const i of lista) {
        const tr = el("tr");
        tr.append(
          celula(txt(i.arquivo_nome)),
          celula(i.pessoas && i.pessoas.nome ? i.pessoas.nome : "-"),
          celula(dataCompleta(i.criado_em)),
          celula(String(i.total_linhas), "num"),
          celula(String(i.total_reincidentes), "num")
        );
        corpo.appendChild(tr);
      }
      st.textContent = lista.length ? "" : "Nenhuma importação ainda.";
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      st.textContent = "Não foi possível carregar o histórico.";
      st.className = "envio-status erro";
    }
  }

  function msgFuncao(status, dados) {
    if (dados && typeof dados.erro === "string") return dados.erro + (dados.com ? " (" + dados.com + ")" : "");
    if (status === 403) return "Sua conta não tem permissão para esta ação.";
    return "Não foi possível concluir. Tente de novo.";
  }
  const MSG_SEM_SERVIDOR = "Não foi possível falar com o servidor. Confira a função gerenciar-estrutura e a configuração de origem (ALLOWED_ORIGIN).";

  function statusPes(texto, erro) {
    for (const id of ["pes-status", "eq-status"]) {
      const p = $(id);
      p.textContent = texto || "";
      p.className = "envio-status" + (erro ? " erro" : "");
    }
  }
  function statusEditorPes(texto, erro) {
    const p = $("pes-editor-status");
    p.textContent = texto || "";
    p.className = "envio-status" + (erro ? " erro" : "");
  }

  function limparPessoas() {
    pessoasDados = [];
    equipesDados = [];
    $("eq-corpo").replaceChildren();
    $("eq-resumo").replaceChildren();
    $("pes-corpo").replaceChildren();
    $("pes-resumo").replaceChildren();
    fecharEditorPessoa();
    statusPes("");
    mostrarVista("acompanhamento", false);
    $("imp-corpo").replaceChildren();
    limparJanelas();
    limparDiagnostico();
  }

  async function carregarPessoas() {
    statusPes("Carregando…");
    try {
      const { status, dados } = await chamarFuncao("gerenciar-estrutura", { acao: "listar" });
      if (status === 401) return sair("Sua sessão expirou. Entre novamente.");
      if (status !== 200) return statusPes(msgFuncao(status, dados), true);
      pessoasDados = (dados.pessoas || []).filter((p) => PAPEIS_GERENCIAVEIS.includes(p.papel));
      equipesDados = dados.equipes || [];
      statusPes("Atualizado às " + hora(new Date().toISOString()) + ".");
      desenharPessoas();
      desenharEquipes();
      preencherPessoasDiag();
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      statusPes(MSG_SEM_SERVIDOR, true);
    }
  }

  function chipChat(sit, n, rotulo) {
    const d = el("div", "leg");
    d.dataset.sit = LAMPADA_CHAT[sit];
    d.append(lampada(LAMPADA_CHAT[sit], false), el("span", "leg-num", String(n)), el("span", "leg-rot", rotulo));
    return d;
  }

  function desenharPessoas() {
    // Prontidão: só quem recebe cards (fiscal e supervisor ativos) conta aqui
    const conta = { ok: 0, sem: 0, teste: 0 };
    for (const p of pessoasDados) if (p.ativo && recebeCard(p)) conta[p.chat] = (conta[p.chat] || 0) + 1;
    $("pes-resumo").replaceChildren(
      chipChat("ok", conta.ok, "Com código"),
      chipChat("sem", conta.sem, "Sem código"),
      chipChat("teste", conta.teste, "ID de teste")
    );

    const q = normalizar(pesFiltros.busca);
    const lista = pessoasDados
      .filter((p) => (pesFiltros.inativos || p.ativo))
      .filter((p) => !pesFiltros.papel || p.papel === pesFiltros.papel)
      .filter((p) => !pesFiltros.chat || (recebeCard(p) && p.chat === pesFiltros.chat))
      .filter((p) => !q || normalizar(p.nome + " " + (p.matricula || "")).includes(q))
      .sort((a, b) => (ORDEM_PAPEL[a.papel] - ORDEM_PAPEL[b.papel]) || a.nome.localeCompare(b.nome, "pt-BR"));

    const corpo = $("pes-corpo");
    corpo.replaceChildren();
    for (const p of lista) {
      const tr = el("tr", p.ativo ? "" : "inativa");

      const tdNome = el("td");
      tdNome.append(el("strong", "", p.nome));
      if (!p.ativo) tdNome.append(el("span", "tag-inativa", "inativo"));
      tr.appendChild(tdNome);

      tr.append(celula(ROTULO_PAPEL[p.papel] || p.papel), celula(txt(p.matricula)), celula(String(p.equipes || 0), "num"));

      const tdChat = el("td");
      if (recebeCard(p)) {
        const c = el("span", "chat-celula");
        const rot = p.chat === "ok" ? "Cadastrado (termina em " + p.chat_final + ")" : p.chat === "teste" ? "ID de teste" : "Sem código";
        c.append(lampada(LAMPADA_CHAT[p.chat], false), el("span", "", rot));
        tdChat.appendChild(c);
      } else {
        tdChat.append(el("span", "muted", "Não recebe cards"));
      }
      tr.appendChild(tdChat);

      const tdLogin = el("td");
      if (p.papel === "fiscal") {
        tdLogin.append(el("span", "muted", "Não usa a página"));
      } else {
        const c = el("span", "chat-celula");
        c.append(lampada(p.tem_login ? "resolvido" : "sem_notificacao", false), el("span", "", p.tem_login ? "Com login" : "Sem login"));
        tdLogin.appendChild(c);
        if (p.tem_login && p.email) tdLogin.append(el("span", "eq-base", p.email));
      }
      tr.appendChild(tdLogin);

      const tdAcao = el("td");
      const b = el("button", "secundario", "Editar");
      b.type = "button";
      b.setAttribute("aria-label", "Editar " + p.nome);
      b.addEventListener("click", () => abrirEditorPessoa(p));
      tdAcao.appendChild(b);
      tr.appendChild(tdAcao);
      corpo.appendChild(tr);
    }
    $("pes-vazio").hidden = lista.length > 0;
    $("pes-tabela").hidden = lista.length === 0;
  }

  function ajustarCamposEditor() {
    const papel = $("pes-papel").value;
    $("pes-campo-matricula").hidden = papel !== "fiscal";
    $("pes-campo-chat").hidden = !(papel === "fiscal" || papel === "supervisor");   // só quem recebe cards
    $("pes-campo-login").hidden = papel === "fiscal";                                 // fiscal não usa a página
  }

  function desarmarDesligar() {
    if (pesDesligarArmado) { clearTimeout(pesDesligarArmado); pesDesligarArmado = null; }
    $("btn-pes-desligar-login").textContent = "Desligar login";
  }

  function desarmarRemover() {
    if (pesRemoverArmado) { clearTimeout(pesRemoverArmado); pesRemoverArmado = null; }
    $("btn-pes-remover-chat").textContent = "Remover código";
  }

  function abrirEditorPessoa(p) {
    pesEditando = p || null;
    desarmarRemover();
    desarmarDesligar();
    statusEditorPes("");
    $("pes-editor-titulo").textContent = p ? "Editar pessoa" : "Nova pessoa";
    $("pes-nome").value = p ? p.nome : "";
    $("pes-papel").value = p ? p.papel : "fiscal";
    $("pes-matricula").value = p && p.matricula ? p.matricula : "";
    $("pes-ativo").checked = p ? p.ativo : true;
    $("pes-chat").value = "";
    $("pes-chat-info").textContent =
      p && p.chat === "ok" ? "Já tem código (termina em " + p.chat_final + "). Para trocar, digite o novo."
      : p && p.chat === "teste" ? "Tem um ID de teste. Digite o código real para substituir."
      : "Ainda sem código. A pessoa manda /start para o bot e informa o número que ele devolver.";
    $("btn-pes-remover-chat").hidden = !(p && p.chat !== "sem");
    $("pes-login").value = "";
    $("pes-login-info").textContent = p && p.tem_login
      ? "Login ligado a " + p.email + ". Para trocar, digite outro e-mail."
      : "Sem login. Crie o usuário antes em Authentication, Users, no Supabase (marque Auto Confirm) e digite aqui o mesmo e-mail.";
    $("btn-pes-desligar-login").hidden = !(p && p.tem_login);
    ajustarCamposEditor();
    $("pes-editor").hidden = false;
    $("pes-editor").scrollIntoView({ block: "start" });
    $("pes-nome").focus();
  }

  function fecharEditorPessoa() {
    pesEditando = null;
    desarmarRemover();
    desarmarDesligar();
    $("pes-editor").hidden = true;
    $("pes-chat").value = "";
    $("pes-login").value = "";
    statusEditorPes("");
  }

  async function aoSalvarPessoa(ev) {
    ev.preventDefault();
    const btn = $("btn-pes-salvar");
    const papel = $("pes-papel").value;
    const codigo = $("pes-chat").value.trim();
    if (codigo && !/^\d{4,15}$/.test(codigo)) {
      return statusEditorPes("Código inválido. Use só os dígitos que o bot mostrou no /start.", true);
    }
    btn.disabled = true;
    statusEditorPes("Salvando…");
    try {
      const corpo = {
        acao: "salvar_pessoa", nome: $("pes-nome").value, papel,
        matricula: papel === "fiscal" ? $("pes-matricula").value : "", ativo: $("pes-ativo").checked,
      };
      if (pesEditando) corpo.id = pesEditando.id;
      const r = await chamarFuncao("gerenciar-estrutura", corpo);
      if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
      if (r.status !== 200) return statusEditorPes(msgFuncao(r.status, r.dados), true);

      // A pessoa já foi salva: se algo depois falhar, o editor continua aberto NESSA pessoa (não cria duplicada)
      const reabrir = async (msg) => {
        await carregarPessoas();
        pesEditando = pessoasDados.find((x) => x.id === r.dados.id) || pesEditando;
        statusEditorPes(msg, true);
      };
      if (codigo && (papel === "fiscal" || papel === "supervisor")) {
        const r2 = await chamarFuncao("gerenciar-estrutura", { acao: "definir_chat", pessoa_id: r.dados.id, chat_id: codigo });
        if (r2.status !== 200) return await reabrir("Pessoa salva, mas o código não: " + msgFuncao(r2.status, r2.dados));
      }
      const login = $("pes-login").value.trim();
      if (login && papel !== "fiscal") {
        const r3 = await chamarFuncao("gerenciar-estrutura", { acao: "vincular_login", pessoa_id: r.dados.id, email: login });
        if (r3.status !== 200) return await reabrir("Pessoa salva, mas o login não: " + msgFuncao(r3.status, r3.dados));
      }
      await carregarPessoas();
      fecharEditorPessoa();
      statusPes("Salvo.");
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      statusEditorPes(MSG_SEM_SERVIDOR, true);
    } finally {
      btn.disabled = false;
    }
  }

  // Desligar o login tira o acesso da pessoa à página: pede um segundo clique para confirmar
  async function aoDesligarLogin() {
    if (!pesEditando) return;
    if (!pesDesligarArmado) {
      $("btn-pes-desligar-login").textContent = "Clique de novo para confirmar";
      pesDesligarArmado = setTimeout(desarmarDesligar, 5000);
      return;
    }
    desarmarDesligar();
    statusEditorPes("Desligando…");
    try {
      const r = await chamarFuncao("gerenciar-estrutura", { acao: "vincular_login", pessoa_id: pesEditando.id, email: null });
      if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
      if (r.status !== 200) return statusEditorPes(msgFuncao(r.status, r.dados), true);
      await carregarPessoas();
      fecharEditorPessoa();
      statusPes("Login desligado.");
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      statusEditorPes(MSG_SEM_SERVIDOR, true);
    }
  }

  // Remover o código para de entregar cards à pessoa: pede um segundo clique para confirmar
  async function aoRemoverCodigo() {
    if (!pesEditando) return;
    if (!pesRemoverArmado) {
      $("btn-pes-remover-chat").textContent = "Clique de novo para confirmar";
      pesRemoverArmado = setTimeout(desarmarRemover, 5000);
      return;
    }
    desarmarRemover();
    statusEditorPes("Removendo…");
    try {
      const r = await chamarFuncao("gerenciar-estrutura", { acao: "definir_chat", pessoa_id: pesEditando.id, chat_id: null });
      if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
      if (r.status !== 200) return statusEditorPes(msgFuncao(r.status, r.dados), true);
      await carregarPessoas();
      fecharEditorPessoa();
      statusPes("Código removido.");
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      statusEditorPes(MSG_SEM_SERVIDOR, true);
    }
  }

  // ---------- Tela de Equipes (só administrador) ----------
  const PAPEIS_VINCULO = ["fiscal", "supervisor", "coordenador"];
  const ROTULO_PLURAL = { fiscal: "Fiscais", supervisor: "Supervisores", coordenador: "Coordenadores" };
  // [filtro, rótulo, cor da lâmpada (reaproveita as das situações)]
  const SITUACOES_EQ = [
    ["", "Todas", "todas"],
    ["sem_fiscal", "Sem fiscal", "nao_respondido"],
    ["sem_supervisor", "Sem supervisor", "com_pendencia"],
    ["sem_coordenador", "Sem coordenador", "enviado"],
    ["manuais", "Editadas na mão", "improcedente"],
  ];

  let eqPagina = 1;
  let eqPassarArmado = null;
  const eqFiltros = { busca: "", fiscal: "", tipo: "", processo: "", situacao: "", inativas: false };

  function pertenceSituacaoEq(e, sit) {
    if (sit === "sem_fiscal") return !e.fiscal;
    if (sit === "sem_supervisor") return !e.supervisor;
    if (sit === "sem_coordenador") return !e.coordenador;
    if (sit === "manuais") return PAPEIS_VINCULO.some((p) => e[p] && e[p].manual);
    return true;
  }

  // Aplica busca, fiscal e "inativas" (a situação é aplicada depois, para os contadores)
  function baseEquipes() {
    const q = normalizar(eqFiltros.busca);
    return equipesDados.filter((e) => {
      if (!eqFiltros.inativas && e.ativo === false) return false;
      if (eqFiltros.fiscal && !(e.fiscal && e.fiscal.id === eqFiltros.fiscal)) return false;
      if (eqFiltros.tipo === "__sem__") { if (e.tipo_equipe) return false; }
      else if (eqFiltros.tipo && e.tipo_equipe !== eqFiltros.tipo) return false;
      if (eqFiltros.processo === "__sem__") { if (e.processo_equipe) return false; }
      else if (eqFiltros.processo && e.processo_equipe !== eqFiltros.processo) return false;
      if (q && !normalizar([e.prefixo, e.base, e.polo, e.regional].join(" ")).includes(q)) return false;
      return true;
    });
  }

  function desenharResumoEq(base) {
    const cont = $("eq-resumo");
    cont.replaceChildren();
    for (const [chave, rotulo, lamp] of SITUACOES_EQ) {
      const n = base.filter((e) => pertenceSituacaoEq(e, chave)).length;
      const b = el("button", "leg");
      b.type = "button";
      b.dataset.sit = lamp;
      b.setAttribute("aria-pressed", String(eqFiltros.situacao === chave));
      b.append(lampada(lamp, false), el("span", "leg-num", String(n)), el("span", "leg-rot", rotulo));
      b.addEventListener("click", () => {
        eqFiltros.situacao = eqFiltros.situacao === chave ? "" : chave;
        eqPagina = 1;
        desenharEquipes();
      });
      cont.appendChild(b);
    }
  }

  function pessoasDoPapel(papel) {
    return pessoasDados.filter((p) => p.papel === papel).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  }
  function rotuloPessoa(p) {
    return p.nome + (p.matricula ? " (" + p.matricula + ")" : "") + (p.ativo ? "" : " (inativo)");
  }

  function montarFiltroFiscalEq() {
    const sel = $("eq-f-fiscal");
    sel.replaceChildren(opcao("", "Todos os fiscais"));
    for (const p of pessoasDoPapel("fiscal")) sel.appendChild(opcao(p.id, rotuloPessoa(p)));
    sel.value = [...sel.options].some((o) => o.value === eqFiltros.fiscal) ? eqFiltros.fiscal : "";
    eqFiltros.fiscal = sel.value;
  }

  // Tipo e processo vêm do cadastro (Total Consolidado). Vazio = ainda sem reimportar a estrutura.
  function montarFiltroCadastroEq(idSelect, campo, chave, rotuloTodos) {
    const sel = $(idSelect);
    const nomes = [...new Set(equipesDados.map((e) => e[campo]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    sel.replaceChildren(opcao("", rotuloTodos));
    for (const n of nomes) sel.appendChild(opcao(n, n));
    if (equipesDados.some((e) => !e[campo])) sel.appendChild(opcao("__sem__", "Sem cadastro"));
    sel.value = [...sel.options].some((o) => o.value === eqFiltros[chave]) ? eqFiltros[chave] : "";
    eqFiltros[chave] = sel.value;
  }

  function celulaResponsavel(e, papel) {
    const td = el("td");
    const caixa = el("div", "cel-resp");
    const sel = document.createElement("select");
    sel.setAttribute("aria-label", ROTULO_PAPEL[papel] + " da equipe " + e.prefixo);
    sel.appendChild(opcao("", "Sem " + papel));
    const atual = e[papel] ? e[papel].id : "";
    for (const p of pessoasDoPapel(papel)) {
      if (!p.ativo && p.id !== atual) continue;       // inativos só aparecem se já estão na equipe
      const o = opcao(p.id, rotuloPessoa(p));
      if (!p.ativo) o.disabled = true;
      sel.appendChild(o);
    }
    sel.value = atual;
    sel.classList.toggle("sem", !atual);

    const trava = el("button", "trava secundario", "🔒");
    trava.type = "button";
    trava.title = "Editado na mão. Clique para voltar ao automático (passa a seguir o arquivo).";
    trava.setAttribute("aria-label", "Voltar ao automático: " + ROTULO_PAPEL[papel] + " da equipe " + e.prefixo);
    trava.hidden = !(e[papel] && e[papel].manual);

    let anterior = atual;
    sel.addEventListener("change", async () => {
      const novo = sel.value || null;
      sel.disabled = true;
      let saiu = false;
      try {
        const r = await chamarFuncao("gerenciar-estrutura", { acao: "definir_responsavel", prefixo: e.prefixo, papel, pessoa_id: novo });
        if (r.status === 401) { saiu = true; return sair("Sua sessão expirou. Entre novamente."); }
        if (r.status !== 200) { sel.value = anterior; return statusPes(msgFuncao(r.status, r.dados), true); }
        anterior = sel.value;
        e[papel] = novo ? { id: novo, manual: true } : null;
        sel.classList.toggle("sem", !novo);
        trava.hidden = !novo;
        statusPes(e.prefixo + ": " + papel + (novo ? " alterado." : " removido."));
        desenharResumoEq(baseEquipes());
      } catch (err) {
        if (err.message === "sem-sessao") { saiu = true; return sair("Sua sessão expirou. Entre novamente."); }
        sel.value = anterior;
        statusPes(MSG_SEM_SERVIDOR, true);
      } finally {
        sel.disabled = false;
        if (!saiu) sel.focus();
      }
    });

    trava.addEventListener("click", async () => {
      trava.disabled = true;
      let saiu = false;
      try {
        const r = await chamarFuncao("gerenciar-estrutura", { acao: "liberar_vinculo", prefixo: e.prefixo, papel });
        if (r.status === 401) { saiu = true; return sair("Sua sessão expirou. Entre novamente."); }
        if (r.status !== 200) return statusPes(msgFuncao(r.status, r.dados), true);
        if (e[papel]) e[papel].manual = false;
        trava.hidden = true;
        statusPes(e.prefixo + ": " + papel + " voltou ao automático. A próxima importação do Total Consolidado pode trocá-lo.");
        desenharResumoEq(baseEquipes());
      } catch (err) {
        if (err.message === "sem-sessao") { saiu = true; return sair("Sua sessão expirou. Entre novamente."); }
        statusPes(MSG_SEM_SERVIDOR, true);
      } finally {
        trava.disabled = false;
      }
    });

    caixa.append(sel, trava);
    td.appendChild(caixa);
    return td;
  }

  function desenharEquipes() {
    const base = baseEquipes();
    desenharResumoEq(base);
    montarFiltroFiscalEq();
    montarFiltroCadastroEq("eq-f-tipo", "tipo_equipe", "tipo", "Todos os tipos");
    montarFiltroCadastroEq("eq-f-processo", "processo_equipe", "processo", "Todos os processos");
    desenharPassarEq();

    const lista = base.filter((e) => pertenceSituacaoEq(e, eqFiltros.situacao));
    const totalPaginas = Math.max(1, Math.ceil(lista.length / porPagina));
    if (eqPagina > totalPaginas) eqPagina = totalPaginas;
    if (eqPagina < 1) eqPagina = 1;
    const daPagina = lista.slice((eqPagina - 1) * porPagina, eqPagina * porPagina);

    const corpo = $("eq-corpo");
    corpo.replaceChildren();
    for (const e of daPagina) {
      const tr = el("tr", e.ativo === false ? "inativa" : "");
      const tdEq = el("td");
      tdEq.append(el("strong", "", e.prefixo));
      if (e.ativo === false) tdEq.append(el("span", "tag-inativa", "inativa"));
      const local = [e.base, e.polo].filter(Boolean).join(" / ");
      if (local) tdEq.append(el("span", "eq-base", local));
      const classe = [e.tipo_equipe, e.processo_equipe].filter(Boolean).join(" · ");
      if (classe) tdEq.append(el("span", "eq-base", classe));
      tr.appendChild(tdEq);
      for (const papel of PAPEIS_VINCULO) tr.appendChild(celulaResponsavel(e, papel));
      corpo.appendChild(tr);
    }
    $("eq-vazio").hidden = lista.length > 0;
    $("eq-tabela").hidden = lista.length === 0;
    desenharPaginacaoEq(lista.length, totalPaginas);
  }

  function desenharPaginacaoEq(total, totalPaginas) {
    $("eq-paginacao").hidden = total === 0;
    const ini = (eqPagina - 1) * porPagina + 1;
    const fim = Math.min(eqPagina * porPagina, total);
    $("eq-pag-info").textContent = total ? "Mostrando " + ini + "–" + fim + " de " + total : "";
    $("eq-por-pagina").value = String(porPagina);

    const cont = $("eq-pag-botoes");
    cont.replaceChildren();
    cont.hidden = totalPaginas <= 1;
    const botao = (rotulo, alvo, o) => {
      const op = o || {};
      const b = el("button", "pag-btn" + (op.atual ? " atual" : ""), rotulo);
      b.type = "button";
      b.disabled = !!op.desativado;
      if (op.aria) b.setAttribute("aria-label", op.aria);
      if (op.atual) b.setAttribute("aria-current", "page");
      b.addEventListener("click", () => {
        eqPagina = alvo;
        desenharEquipes();
        document.querySelector("#vista-equipes .tabela-wrap").scrollIntoView({ block: "start" });
      });
      return b;
    };
    cont.appendChild(botao("‹", eqPagina - 1, { desativado: eqPagina === 1, aria: "Página anterior" }));
    const mostrar = [...new Set([1, eqPagina - 1, eqPagina, eqPagina + 1, totalPaginas])]
      .filter((n) => n >= 1 && n <= totalPaginas).sort((a, b) => a - b);
    let anterior = 0;
    for (const n of mostrar) {
      if (n - anterior > 1) cont.appendChild(el("span", "pag-gap", "…"));
      cont.appendChild(botao(String(n), n, { atual: n === eqPagina, aria: "Página " + n }));
      anterior = n;
    }
    cont.appendChild(botao("›", eqPagina + 1, { desativado: eqPagina === totalPaginas, aria: "Próxima página" }));
  }

  // ----- Passar todas as equipes de uma pessoa para outra -----
  function preencherPessoas(sel, filtro, rotulo) {
    const atual = sel.value;
    sel.replaceChildren(opcao("", "Escolha…"));
    for (const papel of PAPEIS_VINCULO) {
      const grupo = document.createElement("optgroup");
      grupo.label = ROTULO_PLURAL[papel];
      for (const p of pessoasDoPapel(papel).filter(filtro)) grupo.appendChild(opcao(p.id, rotulo(p)));
      if (grupo.children.length) sel.appendChild(grupo);
    }
    sel.value = [...sel.querySelectorAll("option")].some((o) => o.value === atual) ? atual : "";
  }

  function desenharPassarEq() {
    preencherPessoas($("eq-de"), (p) => p.equipes > 0, (p) => p.nome + " (" + p.equipes + (p.equipes === 1 ? " equipe)" : " equipes)"));
    preencherPessoas($("eq-para"), (p) => p.ativo, (p) => p.nome);
  }

  function statusPassar(texto, erro) {
    const p = $("eq-passar-status");
    p.textContent = texto || "";
    p.className = "envio-status" + (erro ? " erro" : "");
  }

  function desarmarPassar() {
    if (eqPassarArmado) { clearTimeout(eqPassarArmado); eqPassarArmado = null; }
    $("btn-eq-passar").textContent = "Passar equipes";
  }

  async function aoPassarEquipes() {
    const origem = pessoasDados.find((p) => p.id === $("eq-de").value);
    const destino = pessoasDados.find((p) => p.id === $("eq-para").value);
    if (!origem || !destino) return statusPassar("Escolha as duas pessoas.", true);
    if (origem.id === destino.id) return statusPassar("Escolha pessoas diferentes.", true);
    if (origem.papel !== destino.papel) return statusPassar("As duas pessoas precisam ter o mesmo papel.", true);

    // Segundo clique confirma (a troca afeta quem recebe os cards)
    if (!eqPassarArmado) {
      $("btn-eq-passar").textContent = "Confirmar: passar " + origem.equipes + " equipe(s) de " + origem.nome + " para " + destino.nome;
      eqPassarArmado = setTimeout(desarmarPassar, 6000);
      return;
    }
    desarmarPassar();
    statusPassar("Passando…");
    try {
      const r = await chamarFuncao("gerenciar-estrutura", { acao: "passar_equipes", de_pessoa_id: origem.id, para_pessoa_id: destino.id });
      if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
      if (r.status !== 200) return statusPassar(msgFuncao(r.status, r.dados), true);
      const n = r.dados.equipes || 0;
      await carregarPessoas();
      statusPassar(n + (n === 1 ? " equipe passou" : " equipes passaram") + " de " + origem.nome + " para " + destino.nome + ".");
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      statusPassar(MSG_SEM_SERVIDOR, true);
    }
  }

  // ---------- Horários de envio (só administrador) ----------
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

  // ----- Alerta diário no Telegram -----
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

  // ---------- Diagnóstico (só administrador) ----------
  const MSG_SEM_DIAG = "Não foi possível falar com a função diagnostico. Ela foi publicada no Supabase? E o ALLOWED_ORIGIN está certo?";
  const LAMPADA_NIVEL = { erro: "nao_respondido", aviso: "enviado", ok: "resolvido" };

  function statusEm(id, texto, erro) {
    const p = $(id);
    p.textContent = texto || "";
    p.className = "envio-status" + (erro ? " erro" : "");
  }

  function haQuanto(iso) {
    if (!iso) return "nunca";
    const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if (min < 1) return "agora";
    if (min < 60) return "há " + min + " min";
    if (min < 1440) return "há " + Math.round(min / 60) + " h";
    return "há " + Math.round(min / 1440) + (Math.round(min / 1440) === 1 ? " dia" : " dias");
  }

  function limparDiagnostico() {
    $("diag-resumo").replaceChildren();
    $("diag-resumo").hidden = true;
    $("diag-achados").replaceChildren();
    $("diag-oe-passos").replaceChildren();
    $("diag-oe-conclusao").hidden = true;
    $("diag-oe").value = "";
    for (const id of ["diag-status", "diag-oe-status", "diag-msg-status", "diag-chat-status", "backup-status"]) statusEm(id, "");
  }

  function preencherPessoasDiag() {
    const sel = $("diag-pessoa");
    const atual = sel.value;
    sel.replaceChildren(opcao("", "Escolha…"));
    for (const papel of ["fiscal", "supervisor"]) {
      const grupo = document.createElement("optgroup");
      grupo.label = ROTULO_PAPEL[papel] + "es";
      for (const p of pessoasDados.filter((x) => x.papel === papel && x.ativo).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"))) {
        grupo.appendChild(opcao(p.id, p.nome));
      }
      if (grupo.children.length) sel.appendChild(grupo);
    }
    sel.value = [...sel.querySelectorAll("option")].some((o) => o.value === atual) ? atual : "";
  }

  async function chamarDiag(corpo) {
    const r = await chamarFuncao("diagnostico", corpo);
    if (r.status === 401) { sair("Sua sessão expirou. Entre novamente."); return null; }
    return r;
  }

  async function rodarDiagnostico() {
    const btn = $("btn-diag-rodar");
    btn.disabled = true;
    statusEm("diag-status", "Verificando…");
    try {
      const r = await chamarDiag({ acao: "geral" });
      if (!r) return;
      if (r.status !== 200) return statusEm("diag-status", msgFuncao(r.status, r.dados), true);
      desenharDiagnostico(r.dados);
      statusEm("diag-status", "Verificado às " + hora(new Date().toISOString()) + ".");
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      statusEm("diag-status", MSG_SEM_DIAG, true);
    } finally {
      btn.disabled = false;
    }
  }

  function desenharDiagnostico(d) {
    const b = d.banco || {};
    const dados = b.dados || {};
    const alvo = b.alvo || {};
    const notif = dados.notificacoes || {};
    const resumo = $("diag-resumo");
    resumo.replaceChildren(
      itemPrevia("Modo", d.modo_teste ? "Teste" : "Produção"),
      itemPrevia("Última importação", haQuanto(dados.ultima_importacao)),
      itemPrevia("Último envio", haQuanto(dados.ultimo_envio)),
      itemPrevia("Última resposta", haQuanto(dados.ultima_resposta)),
      itemPrevia("Último backup baixado", haQuanto(d.backup ? d.backup.ultimo : null)),
      itemPrevia("Prontas para card", alvo.total !== undefined ? alvo.prontas + " de " + alvo.total : "-"),
      itemPrevia("Cards aguardando resposta", (notif.enviado || 0) + (notif.nao_respondido || 0)),
      itemPrevia("Cliques na fila do Telegram", d.webhook ? d.webhook.pendentes : "-"),
      itemPrevia("Conexões do Power BI", b.bi && b.bi.conexoes_agora !== undefined ? b.bi.conexoes_agora + " de " + b.bi.limite_conexoes : "-")
    );
    resumo.hidden = false;

    const ordem = { erro: 0, aviso: 1, ok: 2 };
    const lista = $("diag-achados");
    lista.replaceChildren();
    for (const a of (d.achados || []).slice().sort((x, y) => ordem[x.nivel] - ordem[y.nivel])) {
      const li = el("li");
      const t = el("div", "diag-texto");
      t.append(el("span", "area", a.area), document.createTextNode(a.texto));
      if (a.dica) t.append(el("span", "dica", a.dica));
      li.append(lampada(LAMPADA_NIVEL[a.nivel] || "sem_notificacao", a.nivel === "erro"), t);
      lista.appendChild(li);
    }
  }

  async function aoInvestigarOE(ev) {
    ev.preventDefault();
    const numero = $("diag-oe").value.trim();
    if (!/^\d{1,12}$/.test(numero)) return statusEm("diag-oe-status", "Digite só o número da OE (sem o sufixo entre parênteses).", true);
    const btn = $("btn-diag-oe");
    btn.disabled = true;
    statusEm("diag-oe-status", "Investigando…");
    $("diag-oe-passos").replaceChildren();
    $("diag-oe-conclusao").hidden = true;
    try {
      const r = await chamarDiag({ acao: "investigar_oe", oe: Number(numero) });
      if (!r) return;
      if (r.status !== 200) return statusEm("diag-oe-status", msgFuncao(r.status, r.dados), true);
      statusEm("diag-oe-status", "");
      const ol = $("diag-oe-passos");
      for (const p of r.dados.passos || []) {
        const li = el("li");
        const t = el("div", "diag-texto");
        t.append(el("strong", "", p.titulo));
        if (p.detalhe) t.append(el("span", "dica", p.detalhe));
        li.append(lampada(p.ok === true ? "resolvido" : p.ok === false ? "nao_respondido" : "sem_notificacao", false), t);
        ol.appendChild(li);
      }
      const c = $("diag-oe-conclusao");
      c.className = "diag-conclusao " + (r.dados.conclusao ? r.dados.conclusao.nivel : "aviso");
      c.textContent = r.dados.conclusao ? r.dados.conclusao.texto : "";
      c.hidden = !r.dados.conclusao;
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      statusEm("diag-oe-status", MSG_SEM_DIAG, true);
    } finally {
      btn.disabled = false;
    }
  }

  // ----- Backup (zip montado no navegador, tabela por tabela) -----
  const LEIAME_BACKUP = (data, tabelas, protegido) => [
    "BACKUP DO SISTEMA REINCIDENCIAS DPL",
    "Gerado em " + data + " (horario de Fortaleza).",
    "",
    "ATENCAO: este arquivo tem dados de pessoas (nomes, matriculas, codigos do Telegram).",
    protegido ? "Este arquivo esta protegido por senha (AES-256). Abra com 7-Zip, WinRAR ou WinZip; o Explorador do Windows nao abre. Sem a senha ele nao pode ser recuperado." : "Este arquivo NAO esta protegido por senha.",
    "Guarde em um lugar seguro da empresa e nao envie por e-mail ou aplicativos de mensagem.",
    "",
    "Cada tabela esta em um arquivo .json (uma lista de linhas, exatamente como estao no banco):",
    ...tabelas.map((t) => "  - " + t.nome + ".json: " + t.linhas + " linhas"),
    "",
    "NAO esta neste backup: logins e senhas (Authentication do Supabase), segredos, o Vault e o codigo das funcoes",
    "(o codigo fica no repositorio do projeto).",
    "",
    "COMO RESTAURAR UMA TABELA (feito por quem administra o banco, no SQL Editor do Supabase):",
    "  insert into public.NOME_DA_TABELA",
    "  select * from jsonb_populate_recordset(null::public.NOME_DA_TABELA, $json$ ...conteudo do arquivo... $json$::jsonb)",
    "  on conflict do nothing;",
    "Restaure na ordem: papeis, pessoas, equipes, equipe_responsaveis, janelas_envio, parametros, importacoes, ocorrencias,",
    "ocorrencias_historico, notificacoes, janelas_disparos, alertas_disparos, log_eventos.",
    "Para tabelas grandes, peca ajuda: o conteudo pode ser grande demais para colar de uma vez.",
    "",
  ].join("\r\n");

  async function aoBaixarBackup() {
    const senha = $("backup-senha").value;
    const senha2 = $("backup-senha2").value;
    if (senha || senha2) {
      if (senha !== senha2) return statusEm("backup-status", "As duas senhas não são iguais.", true);
      if (senha.length < 12) return statusEm("backup-status", "A senha precisa ter pelo menos 12 caracteres.", true);
      if (!/^[\x20-\x7e]+$/.test(senha)) return statusEm("backup-status", "Use só letras sem acento, números e símbolos comuns na senha, para o arquivo abrir em qualquer programa.", true);
    }
    const btn = $("btn-backup");
    btn.disabled = true;
    statusEm("backup-status", "Preparando o backup…");
    try {
      const lista = await chamarFuncao("backup", { acao: "tabelas" });
      if (lista.status === 401) return sair("Sua sessão expirou. Entre novamente.");
      if (lista.status !== 200) return statusEm("backup-status", msgFuncao(lista.status, lista.dados), true);

      const enc = new TextEncoder();
      const arquivos = [];
      const resumo = [];
      let totalLinhas = 0;
      for (const t of lista.dados.tabelas || []) {
        const linhas = [];
        let de = 0;
        while (de !== null) {
          statusEm("backup-status", "Baixando " + t.nome + ": " + linhas.length + " de " + t.total + " linhas…");
          const r = await chamarFuncao("backup", { acao: "pagina", tabela: t.nome, de });
          if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
          if (r.status !== 200) return statusEm("backup-status", msgFuncao(r.status, r.dados), true);
          for (const l of r.dados.linhas) linhas.push(l);
          de = r.dados.proximo;
        }
        arquivos.push({ nome: t.nome + ".json", dados: enc.encode(JSON.stringify(linhas)) });
        resumo.push({ nome: t.nome, linhas: linhas.length });
        totalLinhas += linhas.length;
      }

      const quando = new Date().toLocaleString("pt-BR", { timeZone: FUSO });
      arquivos.unshift({ nome: "LEIAME.txt", dados: enc.encode(LEIAME_BACKUP(quando, resumo, !!senha)) });
      let blob;
      if (senha) {
        statusEm("backup-status", "Protegendo o arquivo com senha…");
        blob = await window.Exportar.zipSenha(arquivos, senha, (i, n) => statusEm("backup-status", "Protegendo com senha: arquivo " + (i + 1) + " de " + n + "…"));
      } else {
        blob = window.Exportar.zip(arquivos);
      }
      baixar(blob, nomeArquivoExport().replace("reincidencias_", "backup_reincidencias_") + (senha ? "_com-senha" : "") + ".zip");
      $("backup-senha").value = "";
      $("backup-senha2").value = "";

      // Registra que o backup foi feito (o Diagnóstico lembra quando ele ficar velho)
      await chamarFuncao("backup", { acao: "concluir", tabelas: resumo.length, linhas: totalLinhas });
      statusEm("backup-status", "Backup baixado" + (senha ? " (protegido por senha)" : " (SEM senha)") + ": " + resumo.length + " tabelas e " + totalLinhas + " linhas. Guarde o arquivo em um lugar seguro" + (senha ? " e a senha no gerenciador de senhas." : "."));
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      statusEm("backup-status", "Não foi possível falar com a função backup. Ela foi publicada no Supabase?", true);
    } finally {
      btn.disabled = false;
    }
  }

  async function aoTestarMensagem() {
    const btn = $("btn-diag-msg");
    btn.disabled = true;
    statusEm("diag-msg-status", "Enviando…");
    try {
      const r = await chamarDiag({ acao: "testar_mensagem" });
      if (!r) return;
      if (r.status !== 200 && !(r.dados && r.dados.erro)) return statusEm("diag-msg-status", msgFuncao(r.status, r.dados), true);
      if (r.dados.ok) statusEm("diag-msg-status", "Enviada. Confira o seu Telegram: se a mensagem chegou, o bot e o seu chat estão funcionando.");
      else statusEm("diag-msg-status", r.dados.erro || "Não foi possível enviar.", true);
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      statusEm("diag-msg-status", MSG_SEM_DIAG, true);
    } finally {
      btn.disabled = false;
    }
  }

  async function aoVerificarChat() {
    const id = $("diag-pessoa").value;
    if (!id) return statusEm("diag-chat-status", "Escolha uma pessoa.", true);
    const btn = $("btn-diag-chat");
    btn.disabled = true;
    statusEm("diag-chat-status", "Consultando o Telegram…");
    try {
      const r = await chamarDiag({ acao: "verificar_chat", pessoa_id: id });
      if (!r) return;
      if (r.status !== 200 && !(r.dados && r.dados.erro)) return statusEm("diag-chat-status", msgFuncao(r.status, r.dados), true);
      if (r.dados.ok) {
        statusEm("diag-chat-status", r.dados.primeiro_nome
          ? "Código encontrado: o Telegram mostra o primeiro nome \"" + r.dados.primeiro_nome + "\". Confira se é a pessoa certa. (Não detecta se ela bloqueou o bot.)"
          : "Código encontrado. (Não detecta se a pessoa bloqueou o bot.)");
      } else {
        statusEm("diag-chat-status", r.dados.erro || "Não foi possível verificar.", true);
      }
    } catch (e) {
      if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
      statusEm("diag-chat-status", MSG_SEM_DIAG, true);
    } finally {
      btn.disabled = false;
    }
  }

  // ---------- Tema (automático / claro / escuro) ----------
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

  // ---------- Início ----------
  function ligarEventos() {
    for (const b of document.querySelectorAll(".tema button")) {
      b.addEventListener("click", () => aplicarTema(b.dataset.tema));
    }
    aplicarTema(temaAtual());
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
    $("eq-f-fiscal").addEventListener("change", (ev) => { eqFiltros.fiscal = ev.target.value; eqPagina = 1; desenharEquipes(); });
    $("eq-f-tipo").addEventListener("change", (ev) => { eqFiltros.tipo = ev.target.value; eqPagina = 1; desenharEquipes(); });
    $("eq-f-processo").addEventListener("change", (ev) => { eqFiltros.processo = ev.target.value; eqPagina = 1; desenharEquipes(); });
    $("eq-f-inativas").addEventListener("change", (ev) => { eqFiltros.inativas = ev.target.checked; eqPagina = 1; desenharEquipes(); });
    $("btn-eq-limpar").addEventListener("click", () => {
      eqFiltros.busca = ""; eqFiltros.fiscal = ""; eqFiltros.tipo = ""; eqFiltros.processo = ""; eqFiltros.situacao = ""; eqFiltros.inativas = false;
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
    $("btn-hor-recarregar").addEventListener("click", carregarJanelas);
    $("btn-hor-nova").addEventListener("click", () => abrirEditorHor(null));
    $("btn-hor-cancelar").addEventListener("click", fecharEditorHor);
    $("btn-hor-remover").addEventListener("click", aoRemoverJanela);
    $("hor-editor").addEventListener("submit", aoSalvarJanela);
    $("alerta-form").addEventListener("submit", aoSalvarAlerta);
    $("btn-alerta-agora").addEventListener("click", aoEnviarAlertaAgora);
    $("btn-diag-rodar").addEventListener("click", rodarDiagnostico);
    $("diag-oe-form").addEventListener("submit", aoInvestigarOE);
    $("btn-diag-msg").addEventListener("click", aoTestarMensagem);
    $("btn-diag-chat").addEventListener("click", aoVerificarChat);
    $("btn-backup").addEventListener("click", aoBaixarBackup);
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
    $("f-por-pagina").addEventListener("change", (ev) => {
      const n = Number(ev.target.value);
      porPagina = OPCOES_POR_PAGINA.includes(n) ? n : 20;
      guardarPorPagina(porPagina);
      pagina = 1;
      desenhar();
    });
    $("btn-limpar").addEventListener("click", () => {
      pagina = 1;
      filtros.busca = ""; filtros.situacao = ""; filtros.fiscal = ""; filtros.status = ""; filtros.tipo = ""; filtros.processo = ""; filtros.inativas = false;
      $("f-busca").value = ""; $("f-situacao").value = ""; $("f-fiscal").value = ""; $("f-status").value = ""; $("f-tipo").value = ""; $("f-processo").value = ""; $("f-inativas").checked = false;
      desenhar();
    });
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
