// Tela Equipes (só administrador): quem cuida de cada equipe e passar equipes de uma pessoa para outra.
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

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

const eqFiltros = { busca: "", fiscal: "", supervisor: "", coordenador: "", tipo: "", processo: "", situacao: "", inativas: false };

function pertenceSituacaoEq(e, sit) {
  if (sit === "sem_fiscal") return !e.fiscal;
  if (sit === "sem_supervisor") return !e.supervisor;
  if (sit === "sem_coordenador") return !e.coordenador;
  if (sit === "manuais") return PAPEIS_VINCULO.some((p) => e[p] && e[p].manual);
  return true;
}

// Aplica busca, fiscal, supervisor, coordenador e "inativas" (a situação é aplicada depois, para os contadores)
function baseEquipes() {
  const q = normalizar(eqFiltros.busca);
  return equipesDados.filter((e) => {
    if (!eqFiltros.inativas && e.ativo === false) return false;
    for (const papel of PAPEIS_VINCULO) {
      if (eqFiltros[papel] && !(e[papel] && e[papel].id === eqFiltros[papel])) return false;
    }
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

function montarFiltroPessoaEq(papel) {
  const sel = $("eq-f-" + papel);
  sel.replaceChildren(opcao("", "Todos os " + ROTULO_PLURAL[papel].toLowerCase()));
  for (const p of pessoasDoPapel(papel)) sel.appendChild(opcao(p.id, rotuloPessoa(p)));
  sel.value = [...sel.options].some((o) => o.value === eqFiltros[papel]) ? eqFiltros[papel] : "";
  eqFiltros[papel] = sel.value;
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
  for (const papel of PAPEIS_VINCULO) montarFiltroPessoaEq(papel);
  montarFiltroCadastroEq("eq-f-tipo", "tipo_equipe", "tipo", "Todos os tipos");
  montarFiltroCadastroEq("eq-f-processo", "processo_equipe", "processo", "Todos os processos");
  desenharPassarEq();
  preencherSugestoesEq();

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

// Sugestões de tipo e processo: os que já existem no cadastro
function preencherSugestoesEq() {
  for (const [lista, campo] of [["eq-n-tipos", "tipo_equipe"], ["eq-n-processos", "processo_equipe"]]) {
    const dl = $(lista);
    dl.replaceChildren();
    const nomes = [...new Set(equipesDados.map((e) => e[campo]).filter(Boolean))].sort((a, b) => a.localeCompare(b, "pt-BR"));
    for (const n of nomes) { const o = document.createElement("option"); o.value = n; dl.appendChild(o); }
  }
}

function statusNova(texto, erro) {
  const p = $("eq-nova-status");
  p.textContent = texto || "";
  p.className = "envio-status" + (erro ? " erro" : "");
}

async function aoCriarEquipe() {
  const prefixo = $("eq-n-prefixo").value.trim().toUpperCase();
  if (!/^PI-[A-Z]{3}-[A-Z]\d{3}[MTN]?$/.test(prefixo)) {
    return statusNova("Prefixo inválido. Use o formato PI-ABC-A123 (com M, T ou N no fim, se houver turno).", true);
  }
  const btn = $("btn-eq-criar");
  btn.disabled = true;
  statusNova("Criando…");
  try {
    const r = await chamarFuncao("gerenciar-estrutura", {
      acao: "criar_equipe", prefixo,
      base: $("eq-n-base").value, polo: $("eq-n-polo").value,
      tipo_equipe: $("eq-n-tipo").value, processo_equipe: $("eq-n-processo").value,
    });
    if (r.status === 401) return sair("Sua sessão expirou. Entre novamente.");
    if (r.status !== 200) return statusNova(msgFuncao(r.status, r.dados), true);
    for (const id of ["eq-n-prefixo", "eq-n-base", "eq-n-polo", "eq-n-tipo", "eq-n-processo"]) $(id).value = "";
    await carregarPessoas();
    eqFiltros.busca = prefixo;
    $("eq-f-busca").value = prefixo;
    eqPagina = 1;
    desenharEquipes();
    statusNova("Equipe " + prefixo + " criada. Escolha o fiscal, o supervisor e o coordenador na tabela.");
  } catch (e) {
    if (e.message === "sem-sessao") return sair("Sua sessão expirou. Entre novamente.");
    statusNova(MSG_SEM_SERVIDOR, true);
  } finally {
    btn.disabled = false;
  }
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
