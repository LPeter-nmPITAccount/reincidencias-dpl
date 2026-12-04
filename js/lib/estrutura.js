// Monta a estrutura (prefixo -> fiscal / supervisor / coordenador) a partir das linhas do
// Total Consolidado. Roda no navegador: CPF, eletricistas, placas e contatos NUNCA são copiados
// nem enviados; só sai o resumo por equipe.
// (É a mesma regra do script 07-estrutura/gerar_csv_estrutura.py.)
(function () {
  "use strict";

  // Prefixo válido do padrão PI-XXX-YNNN com turno opcional no fim
  const PADRAO_PREFIXO = /^PI-[A-Z]{3}-[A-Z]\d{3}[MTN]?$/;
  // Valores que aparecem nos campos de pessoa mas não são pessoas
  const NAO_PESSOA = ["FERIAS", "DESLIGADO", "INSS", "RESERVA", "INATIVO", "ATESTADO", "TRAIN"];
  // Nas equipes de plantão de algumas bases o "fiscal" é um grupo de líderes com um celular só
  // ("LIDER <BASE>"): é uma pessoa válida. Só marcadores sem nome são descartados.
  const MARCADOR_LIDER = /^LIDER(\s*-.*)?$/;

  const semAcento = (s) => String(s).normalize("NFD").replace(/[̀-ͯ]/g, "");
  const chave = (s) => semAcento(s).trim().toLowerCase();

  function texto(v) {
    return String(v === null || v === undefined ? "" : v).trim().replace(/\s+/g, " ");
  }

  function nomePessoa(v) {
    const s = texto(v).toUpperCase();
    if (!s || MARCADOR_LIDER.test(s) || NAO_PESSOA.some((p) => s.startsWith(p))) return "";
    return s;
  }

  function matricula(v) {
    return texto(v).replace(/\.0$/, "");
  }

  // Valor mais frequente (empate: o que apareceu primeiro); ignora vazios
  function maisComum(valores) {
    const contagem = new Map();
    for (const v of valores) if (v) contagem.set(v, (contagem.get(v) || 0) + 1);
    let melhor = "";
    let max = 0;
    for (const [v, n] of contagem) if (n > max) { melhor = v; max = n; }
    return melhor;
  }

  // Lê um campo pelo nome da coluna, sem diferenciar maiúsculas, acentos ou espaços nas pontas
  function campo(linha, nome) {
    return linha[nome];
  }

  const COLUNAS_NECESSARIAS = [
    "prefixo", "matricula_superv_campo", "superv_campo", "superv_operacao", "coordenador", "regional", "polo", "base",
    "tipo_equipe", "processo_equipe",
  ];

  // linhasBrutas: lista de objetos { "nome da coluna": valor }
  // Devolve { equipes: [...], resumo: {...} } ou lança Error("colunas:<lista>") se faltar coluna.
  function gerar(linhasBrutas) {
    // Normaliza os nomes das colunas e descarta todas as outras (privacidade)
    const linhas = linhasBrutas.map((l) => {
      const o = {};
      for (const [k, v] of Object.entries(l)) {
        const c = chave(k);
        if (COLUNAS_NECESSARIAS.includes(c)) o[c] = v;
      }
      return o;
    });

    const presentes = new Set();
    for (const l of linhas) for (const k of Object.keys(l)) presentes.add(k);
    const faltando = ["prefixo"].filter((c) => !presentes.has(c));
    if (faltando.length) throw new Error("colunas:" + faltando.join(","));

    const porPrefixo = new Map();
    let ignoradas = 0;
    for (const r of linhas) {
      const p = texto(campo(r, "prefixo")).toUpperCase();
      if (PADRAO_PREFIXO.test(p)) {
        if (!porPrefixo.has(p)) porPrefixo.set(p, []);
        porPrefixo.get(p).push(r);
      } else if (p) {
        ignoradas++;
      }
    }

    // Nome do fiscal pela matrícula, olhando o arquivo todo (algumas linhas trazem a matrícula
    // mas deixam o nome em branco)
    const nomesPorMatricula = new Map();
    for (const r of linhas) {
      const m = matricula(campo(r, "matricula_superv_campo"));
      if (m) {
        if (!nomesPorMatricula.has(m)) nomesPorMatricula.set(m, []);
        nomesPorMatricula.get(m).push(nomePessoa(campo(r, "superv_campo")));
      }
    }

    // Matrícula sem nome utilizável: não dá para cadastrar a pessoa; o prefixo entra SEM fiscal
    const semNome = new Set();
    for (const [m, nomes] of nomesPorMatricula) if (!maisComum(nomes)) semNome.add(m);

    // Algumas linhas trazem o nome do fiscal mas deixam a matrícula em branco. Se o MESMO nome tem uma única
    // matrícula em outras linhas do arquivo, usa essa matrícula (nome com duas matrículas diferentes não é usado).
    const matriculasPorNome = new Map();
    for (const r of linhas) {
      const m = matricula(campo(r, "matricula_superv_campo"));
      const n = nomePessoa(campo(r, "superv_campo"));
      if (m && n && !semNome.has(m)) {
        if (!matriculasPorNome.has(n)) matriculasPorNome.set(n, new Set());
        matriculasPorNome.get(n).add(m);
      }
    }

    const equipes = [];
    const nomeSemMatricula = [];
    let semFiscalPorMatriculaSemNome = 0;
    let recuperadasPorNome = 0;
    for (const p of [...porPrefixo.keys()].sort()) {
      const rs = porPrefixo.get(p);
      let mat = maisComum(rs.map((r) => matricula(campo(r, "matricula_superv_campo"))));
      if (semNome.has(mat)) { mat = ""; semFiscalPorMatriculaSemNome++; }
      if (!mat) {
        const nome = maisComum(rs.map((r) => nomePessoa(campo(r, "superv_campo"))));
        const achadas = nome ? matriculasPorNome.get(nome) : null;
        if (achadas && achadas.size === 1) { mat = [...achadas][0]; recuperadasPorNome++; }
        else if (nome) nomeSemMatricula.push(p);
      }
      equipes.push({
        prefixo: p,
        regional: maisComum(rs.map((r) => texto(campo(r, "regional")).toUpperCase())),
        polo: maisComum(rs.map((r) => texto(campo(r, "polo")).toUpperCase())),
        base: maisComum(rs.map((r) => texto(campo(r, "base")).toUpperCase())),
        tipo_equipe: maisComum(rs.map((r) => texto(campo(r, "tipo_equipe")).toUpperCase())),
        processo_equipe: maisComum(rs.map((r) => texto(campo(r, "processo_equipe")).toUpperCase())),
        fiscal_matricula: mat,
        // Sem matrícula em nenhuma linha: o fiscal entra só pelo nome (o banco liga pelo nome)
        fiscal_nome: mat ? maisComum(nomesPorMatricula.get(mat) || []) : maisComum(rs.map((r) => nomePessoa(campo(r, "superv_campo")))),
        supervisor_nome: maisComum(rs.map((r) => nomePessoa(campo(r, "superv_operacao")))),
        coordenador_nome: maisComum(rs.map((r) => nomePessoa(campo(r, "coordenador")))),
      });
    }

    const distintos = (f) => new Set(equipes.map((e) => e[f]).filter(Boolean)).size;
    return {
      equipes,
      resumo: {
        equipes: equipes.length,
        ignoradas,
        sem_fiscal: equipes.filter((e) => !e.fiscal_matricula && !e.fiscal_nome).length,
        sem_fiscal_por_matricula_sem_nome: semFiscalPorMatriculaSemNome,
        fiscais_recuperados_pelo_nome: recuperadasPorNome,
        equipes_nome_sem_matricula: nomeSemMatricula,
        sem_supervisor: equipes.filter((e) => !e.supervisor_nome).length,
        sem_coordenador: equipes.filter((e) => !e.coordenador_nome).length,
        fiscais: distintos("fiscal_matricula") + new Set(equipes.filter((e) => !e.fiscal_matricula && e.fiscal_nome).map((e) => e.fiscal_nome)).size,
        supervisores: distintos("supervisor_nome"),
        coordenadores: distintos("coordenador_nome"),
      },
    };
  }

  globalThis.Estrutura = { gerar };
})();
