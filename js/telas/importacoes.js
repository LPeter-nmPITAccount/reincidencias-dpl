// Tela Importações: envio do arquivo do Único e do Total Consolidado, com prévia e confirmação.
// Faz parte da página: os arquivos compartilham as mesmas funções e variáveis (veja a ordem no index.html).
"use strict";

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
  $("envio-resumo").replaceChildren();
  $("envio-resumo").hidden = true;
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

// Resumo do que mudou na importação (campos vêm da função SQL, migração 050)
function plural(n, um, varios) { return n + " " + (n === 1 ? um : varios); }

function mostrarResumoImportacao(d) {
  const cont = $("envio-resumo");
  cont.replaceChildren();
  if (typeof d.reinc_antes !== "number" || typeof d.reinc_depois !== "number") { cont.hidden = true; return; }

  const dif = d.reinc_depois - d.reinc_antes;
  const sinal = dif > 0 ? "+" : dif < 0 ? "−" : "";
  const tendencia = dif > 0 ? "subiu" : dif < 0 ? "desceu" : "igual";
  // Queda brusca não é "boa notícia": o título fica neutro e o aviso vermelho abaixo chama a atenção
  const quedaBrusca = d.reinc_antes >= 10 && d.reinc_depois <= d.reinc_antes * 0.7;
  const titulo = el("p", "resumo-titulo " + (quedaBrusca ? "igual" : tendencia));
  titulo.append(
    "Reincidentes ativas: ", el("strong", "", d.reinc_antes + " → " + d.reinc_depois),
    dif === 0 ? " (sem mudança)" : " (" + sinal + Math.abs(dif) + ")"
  );
  cont.appendChild(titulo);

  const linhas = [];
  if (d.novas) linhas.push(plural(d.novas, "ocorrência nova", "ocorrências novas") + " no arquivo.");
  if (d.voltaram) linhas.push(plural(d.voltaram, "ocorrência voltou", "ocorrências voltaram") + " (estavam encerradas e reapareceram).");
  if (d.inativadas) {
    linhas.push(plural(d.inativadas, "ocorrência saiu", "ocorrências saíram") + " do arquivo (encerradas no Único)" +
      (d.saiu_reincidentes ? ", sendo " + plural(d.saiu_reincidentes, "reincidente", "reincidentes") : "") + ".");
  }
  if (d.saiu_com_card_aberto) {
    linhas.push(plural(d.saiu_com_card_aberto, "tinha card sem resposta", "tinham card sem resposta") + ": não serão mais cobradas.");
  }
  if (d.saiu_com_pendencia) {
    linhas.push(plural(d.saiu_com_pendencia, "tinha pendência registrada", "tinham pendência registrada") + ": saem da lista de pendências.");
  }
  if (!linhas.length) linhas.push("Nenhuma ocorrência entrou, voltou ou saiu em relação à importação anterior.");
  const ul = el("ul", "resumo-lista");
  for (const t of linhas) ul.appendChild(el("li", "", t));
  cont.appendChild(ul);

  // Queda grande costuma ser arquivo incompleto ou filtrado errado: pede conferência antes de confiar
  if (quedaBrusca) {
    const pct = Math.round((1 - d.reinc_depois / d.reinc_antes) * 100);
    cont.appendChild(el("p", "resumo-alerta",
      "Queda de " + pct + "% nas reincidentes. Confira se o arquivo do Único está completo (sem filtro) antes de confiar neste número. " +
      "Se estiver errado, a importação pode ser desfeita (função desfazer_ultima_importacao no banco)."));
  }
  cont.hidden = false;
}

async function concluirEnvio(d) {
  pendente = null;
  podeConfirmar = false;
  $("arquivo").value = "";
  statusEnvio(
    "Importação concluída: " + d.total_linhas + " ocorrências (" + d.novas + " novas, " + d.atualizadas +
    " atualizadas), " + d.total_reincidentes + " reincidentes e " + d.inativadas + " encerradas no Único (não vieram no arquivo)."
  );
  mostrarResumoImportacao(d);
  carregarImportacoes();
  await atualizar();
}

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
    itemPrevia("Vínculos editados na mão (preservados)", d.vinculos_manuais || 0),
    itemPrevia("Fiscais achados pelo nome (matrícula vazia na linha)", estPendente.resumo.fiscais_recuperados_pelo_nome || 0),
    itemPrevia("Equipes com fiscal só pelo nome (sem matrícula)", (estPendente.resumo.equipes_nome_sem_matricula || []).length)
  );
  dl.hidden = false;

  const semFiscal = Array.isArray(d.equipes_sem_fiscal) ? d.equipes_sem_fiscal : [];
  $("est-semfiscal").hidden = semFiscal.length === 0;
  $("est-semfiscal-lista").textContent = semFiscal.join(", ");
  const semMat = estPendente.resumo.equipes_nome_sem_matricula || [];
  if (semMat.length) {
    statusEst("Aviso: " + semMat.length + " equipe(s) não têm matrícula do fiscal no arquivo e entrarão com o fiscal só pelo nome: " + semMat.join(", ") + ". Quando a matrícula entrar no arquivo, a próxima importação completa o cadastro da mesma pessoa. Clique em “Confirmar importação” para gravar.");
  }

  estPodeConfirmar = true;
  if (semMat.length === 0) statusEst("Confira os números e clique em “Confirmar importação”. Nada foi gravado ainda.");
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
