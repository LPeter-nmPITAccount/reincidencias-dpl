// Tela Diagnóstico (só administrador): achados, por que a OE não gerou card, testes e backup.
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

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
