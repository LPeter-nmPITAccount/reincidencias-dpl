// Leitor mínimo de .xlsx para o navegador, sem bibliotecas externas.
// O .xlsx é um zip com XMLs: aqui lemos o zip, descompactamos só o que precisa
// (DecompressionStream, nativo do navegador) e montamos as linhas da primeira planilha.
// O arquivo é lido SÓ no navegador; nada sai daqui por este módulo.
(function () {
  "use strict";

  const NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const MAX_DESCOMPRIMIDO = 40 * 1024 * 1024; // proteção contra "zip bomba"
  const MAX_LINHAS_LIDAS = 20000;
  const MAX_COLUNAS = 200;

  const u16 = (dv, o) => dv.getUint16(o, true);
  const u32 = (dv, o) => dv.getUint32(o, true);

  // ---------- Zip ----------
  function listarEntradas(buf) {
    const dv = new DataView(buf);
    const minimo = Math.max(0, buf.byteLength - 22 - 65535);
    let eocd = -1;
    for (let i = buf.byteLength - 22; i >= minimo; i--) {
      if (u32(dv, i) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error("zip");

    const total = u16(dv, eocd + 10);
    let pos = u32(dv, eocd + 16);
    if (total === 0xffff || pos === 0xffffffff) throw new Error("zip64");

    const nomeDe = new TextDecoder("utf-8");
    const entradas = new Map();
    for (let i = 0; i < total; i++) {
      if (pos + 46 > buf.byteLength || u32(dv, pos) !== 0x02014b50) throw new Error("zip");
      const metodo = u16(dv, pos + 10);
      const comprimido = u32(dv, pos + 20);
      const nomeLen = u16(dv, pos + 28);
      const extraLen = u16(dv, pos + 30);
      const comentLen = u16(dv, pos + 32);
      const inicio = u32(dv, pos + 42);
      if (pos + 46 + nomeLen > buf.byteLength) throw new Error("zip");
      const nome = nomeDe.decode(new Uint8Array(buf, pos + 46, nomeLen));
      entradas.set(nome, { metodo, comprimido, inicio });
      pos += 46 + nomeLen + extraLen + comentLen;
    }
    return entradas;
  }

  async function lerTexto(buf, e) {
    const dv = new DataView(buf);
    if (e.inicio + 30 > buf.byteLength || u32(dv, e.inicio) !== 0x04034b50) throw new Error("zip");
    const ini = e.inicio + 30 + u16(dv, e.inicio + 26) + u16(dv, e.inicio + 28);
    if (ini + e.comprimido > buf.byteLength) throw new Error("zip");
    const dados = new Uint8Array(buf, ini, e.comprimido);

    let bytes;
    if (e.metodo === 0) {
      if (dados.length > MAX_DESCOMPRIMIDO) throw new Error("grande");
      bytes = dados;
    } else if (e.metodo === 8) {
      if (typeof DecompressionStream === "undefined") throw new Error("navegador");
      const leitor = new Blob([dados]).stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
      const partes = [];
      let total = 0;
      for (;;) {
        const { done, value } = await leitor.read();
        if (done) break;
        total += value.length;
        if (total > MAX_DESCOMPRIMIDO) { await leitor.cancel(); throw new Error("grande"); }
        partes.push(value);
      }
      bytes = new Uint8Array(total);
      let o = 0;
      for (const p of partes) { bytes.set(p, o); o += p.length; }
    } else {
      throw new Error("metodo");
    }
    return new TextDecoder("utf-8").decode(bytes);
  }

  // ---------- XML ----------
  function lerXml(texto) {
    const doc = new DOMParser().parseFromString(texto, "application/xml");
    if (doc.getElementsByTagName("parsererror").length) throw new Error("xml");
    return doc;
  }

  function textoDe(no) {
    let s = "";
    for (const t of no.getElementsByTagNameNS(NS, "t")) {
      if (t.parentNode && t.parentNode.localName === "rPh") continue; // fonética: ignorar
      s += t.textContent || "";
    }
    return s;
  }

  function indiceColuna(ref) {
    const m = /^[A-Z]+/.exec(ref || "");
    if (!m) return -1;
    let n = 0;
    for (const ch of m[0]) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  }

  // ---------- Principal ----------
  // Devolve uma lista de objetos { "OE": "...", "EQUIPE": "...", ... } (valores como texto).
  // Descobre qual arquivo é a PRIMEIRA aba (na ordem do workbook); cai para sheet1.xml se não achar
  async function primeiraAba(buf, entradas) {
    try {
      const wb = lerXml(await lerTexto(buf, entradas.get("xl/workbook.xml")));
      const rels = lerXml(await lerTexto(buf, entradas.get("xl/_rels/workbook.xml.rels")));
      const aba = wb.getElementsByTagNameNS(NS, "sheet")[0];
      const id = aba && aba.getAttributeNS("http://schemas.openxmlformats.org/officeDocument/2006/relationships", "id");
      for (const r of rels.getElementsByTagName("Relationship")) {
        if (r.getAttribute("Id") === id) {
          const alvo = r.getAttribute("Target").replace(/^\//, "");
          const nome = alvo.startsWith("xl/") ? alvo : "xl/" + alvo;
          if (entradas.has(nome)) return nome;
        }
      }
    } catch (_) { /* usa o padrão abaixo */ }
    if (entradas.has("xl/worksheets/sheet1.xml")) return "xl/worksheets/sheet1.xml";
    return [...entradas.keys()].filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort()[0] || null;
  }

  // opcoes.cabecalho: texto da célula que identifica a linha de cabeçalho (padrão "OE").
  // Sem diferenciar maiúsculas de minúsculas.
  async function ler(buf, opcoes) {
    const marcador = String((opcoes && opcoes.cabecalho) || "OE").trim().toLowerCase();
    const entradas = listarEntradas(buf);

    const compartilhadas = [];
    const ss = entradas.get("xl/sharedStrings.xml");
    if (ss) {
      const doc = lerXml(await lerTexto(buf, ss));
      for (const si of doc.getElementsByTagNameNS(NS, "si")) compartilhadas.push(textoDe(si));
    }

    const nomeAba = await primeiraAba(buf, entradas);
    if (!nomeAba) throw new Error("sem-planilha");

    const aba = lerXml(await lerTexto(buf, entradas.get(nomeAba)));
    const matriz = [];
    for (const row of aba.getElementsByTagNameNS(NS, "row")) {
      if (matriz.length >= MAX_LINHAS_LIDAS) throw new Error("grande");
      const valores = [];
      let temAlgo = false;
      for (const c of row.getElementsByTagNameNS(NS, "c")) {
        const i = indiceColuna(c.getAttribute("r"));
        if (i < 0 || i >= MAX_COLUNAS) continue;
        const tipo = c.getAttribute("t");
        let v;
        if (tipo === "inlineStr") {
          v = textoDe(c);
        } else {
          const ve = c.getElementsByTagNameNS(NS, "v")[0];
          v = ve ? ve.textContent || "" : "";
          if (tipo === "s" && v !== "") v = compartilhadas[Number(v)] ?? "";
        }
        valores[i] = v;
        if (v !== "") temAlgo = true;
      }
      if (temAlgo) matriz.push(Array.from(valores, (x) => x ?? ""));
    }

    // Cabeçalho = primeira linha que tem a célula marcadora (padrão "OE")
    const h = matriz.findIndex((l) => l.some((c) => String(c).trim().toLowerCase() === marcador));
    if (h < 0) throw new Error("sem-cabecalho");
    const cab = matriz[h].map((c) => String(c).trim());

    const linhas = [];
    for (const l of matriz.slice(h + 1)) {
      const o = {};
      cab.forEach((nome, i) => { if (nome) o[nome] = l[i] ?? ""; });
      linhas.push(o);
    }
    return linhas;
  }

  window.LerXlsx = { ler };
})();
