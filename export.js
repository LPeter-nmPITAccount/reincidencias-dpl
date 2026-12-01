// Exportação da tabela para CSV e XLSX, feita inteira no navegador (nada é enviado a servidor).
// Os dados são montados em partes (lotes de linhas), cedendo a vez ao navegador entre elas,
// para a página não travar e para poder mostrar o andamento.
(function () {
  "use strict";

  const LOTE = 500;
  const enc = new TextEncoder();

  const cedeVez = () => new Promise((ok) => setTimeout(ok, 0));

  // ---------- CSV (separador ";" e UTF-8 com BOM: abre certo no Excel em português) ----------
  function celulaCsv(v) {
    if (v === null || v === undefined) return "";
    if (typeof v === "number") return String(v).replace(".", ",");
    let s = String(v);
    // Evita que o Excel trate o texto como fórmula (=, +, -, @) ao abrir o arquivo
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    if (/[;"\r\n]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
    return s;
  }

  async function csv(colunas, linhas, progresso) {
    const partes = ["﻿", colunas.map((c) => celulaCsv(c.titulo)).join(";") + "\r\n"];
    for (let i = 0; i < linhas.length; i += LOTE) {
      const lote = linhas.slice(i, i + LOTE);
      partes.push(lote.map((r) => colunas.map((c) => celulaCsv(c.valor(r))).join(";")).join("\r\n") + "\r\n");
      if (progresso) progresso(Math.min(i + LOTE, linhas.length), linhas.length);
      await cedeVez();
    }
    return new Blob(partes, { type: "text/csv;charset=utf-8" });
  }

  // ---------- XLSX ----------
  function xmlTexto(s) {
    return String(s)
      .replace(/[^\u0009\u000A\u000D -퟿-�]/g, "") // caracteres proibidos em XML
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  }

  function letraColuna(i) {
    let s = "";
    for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
    return s;
  }

  function celulaXlsx(v, ref, estilo) {
    const e = estilo ? ` s="${estilo}"` : "";
    if (v === null || v === undefined || v === "") return "";
    if (typeof v === "number" && Number.isFinite(v)) return `<c r="${ref}"${e}><v>${v}</v></c>`;
    return `<c r="${ref}"${e} t="inlineStr"><is><t xml:space="preserve">${xmlTexto(v)}</t></is></c>`;
  }

  // CRC-32 (exigido pelo formato zip)
  const TAB = (() => {
    const t = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(b) {
    let c = 0xffffffff;
    for (let i = 0; i < b.length; i++) c = TAB[(c ^ b[i]) & 255] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  // Zip simples, sem compressão (método 0): suficiente e sem depender de nada do navegador.
  function zip(arquivos, tipo) {
    const d = new Date();
    const dosData = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const dosHora = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);

    const locais = [];
    const central = [];
    let deslocamento = 0;

    for (const a of arquivos) {
      const nome = enc.encode(a.nome);
      const crc = crc32(a.dados);

      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true);
      lh.setUint16(4, 20, true);
      lh.setUint16(6, 0x0800, true);          // nomes em UTF-8
      lh.setUint16(8, 0, true);               // sem compressão
      lh.setUint16(10, dosHora, true);
      lh.setUint16(12, dosData, true);
      lh.setUint32(14, crc, true);
      lh.setUint32(18, a.dados.length, true);
      lh.setUint32(22, a.dados.length, true);
      lh.setUint16(26, nome.length, true);
      lh.setUint16(28, 0, true);
      locais.push(new Uint8Array(lh.buffer), nome, a.dados);

      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true);
      ch.setUint16(4, 20, true);
      ch.setUint16(6, 20, true);
      ch.setUint16(8, 0x0800, true);
      ch.setUint16(10, 0, true);
      ch.setUint16(12, dosHora, true);
      ch.setUint16(14, dosData, true);
      ch.setUint32(16, crc, true);
      ch.setUint32(20, a.dados.length, true);
      ch.setUint32(24, a.dados.length, true);
      ch.setUint16(28, nome.length, true);
      ch.setUint32(42, deslocamento, true);
      central.push(new Uint8Array(ch.buffer), nome);

      deslocamento += 30 + nome.length + a.dados.length;
    }

    const tamCentral = central.reduce((s, p) => s + p.length, 0);
    const fim = new DataView(new ArrayBuffer(22));
    fim.setUint32(0, 0x06054b50, true);
    fim.setUint16(8, arquivos.length, true);
    fim.setUint16(10, arquivos.length, true);
    fim.setUint32(12, tamCentral, true);
    fim.setUint32(16, deslocamento, true);

    return new Blob([...locais, ...central, new Uint8Array(fim.buffer)], {
      type: tipo || "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
  }

  const CABECALHO_XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
  const NS_MAIN = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
  const NS_REL = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

  async function xlsx(colunas, linhas, progresso, nomeAba) {
    const aba = xmlTexto(nomeAba || "Reincidências").slice(0, 31);

    const linhasXml = [];
    linhasXml.push(
      '<row r="1">' + colunas.map((c, j) => celulaXlsx(c.titulo, letraColuna(j) + "1", 1)).join("") + "</row>"
    );
    for (let i = 0; i < linhas.length; i += LOTE) {
      const lote = linhas.slice(i, i + LOTE);
      lote.forEach((r, k) => {
        const n = i + k + 2;
        linhasXml.push(`<row r="${n}">` + colunas.map((c, j) => celulaXlsx(c.valor(r), letraColuna(j) + n)).join("") + "</row>");
      });
      if (progresso) progresso(Math.min(i + LOTE, linhas.length), linhas.length);
      await cedeVez();
    }

    const larguras = colunas.map((c, j) => `<col min="${j + 1}" max="${j + 1}" width="${c.largura || 16}" customWidth="1"/>`).join("");
    const ultima = letraColuna(colunas.length - 1) + (linhas.length + 1);

    const planilha =
      CABECALHO_XML +
      `<worksheet xmlns="${NS_MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>` +
      `<cols>${larguras}</cols><sheetData>${linhasXml.join("")}</sheetData><autoFilter ref="A1:${ultima}"/></worksheet>`;

    const estilos =
      CABECALHO_XML +
      `<styleSheet xmlns="${NS_MAIN}"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts>` +
      '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
      '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
      '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
      '<cellXfs count="2"><xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/><xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/></cellXfs>' +
      "</styleSheet>";

    const arquivos = [
      ["[Content_Types].xml", CABECALHO_XML +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        "</Types>"],
      ["_rels/.rels", CABECALHO_XML +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        "</Relationships>"],
      ["xl/workbook.xml", CABECALHO_XML +
        `<workbook xmlns="${NS_MAIN}" xmlns:r="${NS_REL}"><sheets><sheet name="${aba}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
      ["xl/_rels/workbook.xml.rels", CABECALHO_XML +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        "</Relationships>"],
      ["xl/styles.xml", estilos],
      ["xl/worksheets/sheet1.xml", planilha],
    ].map(([nome, texto]) => ({ nome, dados: enc.encode(texto) }));

    return zip(arquivos);
  }

  // Zip genérico (usado pelo backup): arquivos = [{ nome: "x.json", dados: Uint8Array }]
  const zipGenerico = (arquivos) => zip(arquivos, "application/zip");

  globalThis.Exportar = { csv, xlsx, zip: zipGenerico };
})();
