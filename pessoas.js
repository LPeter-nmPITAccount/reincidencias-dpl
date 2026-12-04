// Tela Pessoas (só administrador): cadastro, código do Telegram e login na página.
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

const PAPEIS_GERENCIAVEIS = ["fiscal", "supervisor", "coordenador", "gerente"];

const ORDEM_PAPEL = { fiscal: 0, supervisor: 1, coordenador: 2, gerente: 3 };

const ROTULO_PAPEL = { fiscal: "Fiscal", supervisor: "Supervisor", coordenador: "Coordenador", gerente: "Gerente" };

// Cores das lâmpadas reaproveitadas das situações: verde = ok, âmbar = teste, vermelho = sem código
const LAMPADA_CHAT = { ok: "resolvido", teste: "enviado", sem: "nao_respondido" };

let pessoasDados = [];

let equipesDados = [];

let pesEditando = null;        // pessoa em edição (null = nova)

let pesDesligarArmado = null;  // temporizador do "clique de novo" ao desligar o login

let pesRemoverArmado = null;   // temporizador do "clique de novo para confirmar"

const pesFiltros = { busca: "", papel: "", chat: "", inativos: false };

const recebeCard = (p) => p.papel === "fiscal" || p.papel === "supervisor";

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
