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
      // Entrada com senha (AES do WinZip, versão AE-2): método 99, CRC zerado e um campo extra que diz o método real
      const aes = a.aes || null;
      const crc = aes ? 0 : crc32(a.dados);
      const extra = aes ? aes.extra : new Uint8Array(0);
      const original = aes ? aes.original : a.dados.length;
      const versao = aes ? 51 : 20;
      const flags = 0x0800 | (aes ? 0x0001 : 0);   // nomes em UTF-8 (+ "criptografado")
      const metodo = aes ? 99 : 0;                  // 0 = sem compressão

      const lh = new DataView(new ArrayBuffer(30));
      lh.setUint32(0, 0x04034b50, true);
      lh.setUint16(4, versao, true);
      lh.setUint16(6, flags, true);
      lh.setUint16(8, metodo, true);
      lh.setUint16(10, dosHora, true);
      lh.setUint16(12, dosData, true);
      lh.setUint32(14, crc, true);
      lh.setUint32(18, a.dados.length, true);
      lh.setUint32(22, original, true);
      lh.setUint16(26, nome.length, true);
      lh.setUint16(28, extra.length, true);
      locais.push(new Uint8Array(lh.buffer), nome, extra, a.dados);

      const ch = new DataView(new ArrayBuffer(46));
      ch.setUint32(0, 0x02014b50, true);
      ch.setUint16(4, versao, true);
      ch.setUint16(6, versao, true);
      ch.setUint16(8, flags, true);
      ch.setUint16(10, metodo, true);
      ch.setUint16(12, dosHora, true);
      ch.setUint16(14, dosData, true);
      ch.setUint32(16, crc, true);
      ch.setUint32(20, a.dados.length, true);
      ch.setUint32(24, original, true);
      ch.setUint16(28, nome.length, true);
      ch.setUint16(30, extra.length, true);
      ch.setUint32(42, deslocamento, true);
      central.push(new Uint8Array(ch.buffer), nome, extra);

      deslocamento += 30 + nome.length + extra.length + a.dados.length;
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


  // ---------- ZIP com senha (criptografia AES-256 do WinZip, formato AE-2) ----------
  // Abre no 7-Zip, WinRAR e WinZip. (O Explorador do Windows não abre arquivos com AES.)
  // Tudo acontece aqui no navegador; a senha nunca é enviada a lugar nenhum.
  const AES = (() => {
    const xtime = (x) => ((x << 1) ^ (x & 0x80 ? 0x1b : 0)) & 0xff;
    const exp = new Uint8Array(256);
    const log = new Uint8Array(256);
    exp[0] = 1;
    for (let i = 1; i < 255; i++) { exp[i] = exp[i - 1] ^ xtime(exp[i - 1]); log[exp[i]] = i; }   // potências de 3
    const rotl8 = (b, n) => ((b << n) | (b >> (8 - n))) & 0xff;
    const S = new Uint8Array(256);
    for (let x = 0; x < 256; x++) {
      const inv = x === 0 ? 0 : exp[(255 - log[x]) % 255];
      S[x] = inv ^ rotl8(inv, 1) ^ rotl8(inv, 2) ^ rotl8(inv, 3) ^ rotl8(inv, 4) ^ 0x63;
    }
    const Te0 = new Uint32Array(256), Te1 = new Uint32Array(256), Te2 = new Uint32Array(256), Te3 = new Uint32Array(256);
    for (let x = 0; x < 256; x++) {
      const s = S[x], s2 = xtime(s), s3 = s2 ^ s;
      Te0[x] = ((s2 << 24) | (s << 16) | (s << 8) | s3) >>> 0;
      Te1[x] = ((Te0[x] >>> 8) | (Te0[x] << 24)) >>> 0;
      Te2[x] = ((Te0[x] >>> 16) | (Te0[x] << 16)) >>> 0;
      Te3[x] = ((Te0[x] >>> 24) | (Te0[x] << 8)) >>> 0;
    }
    const sub = (w) => ((S[w >>> 24] << 24) | (S[(w >>> 16) & 255] << 16) | (S[(w >>> 8) & 255] << 8) | S[w & 255]) >>> 0;

    // Expande a chave de 256 bits em 60 palavras
    function expandir(chave) {
      const w = new Uint32Array(60);
      for (let i = 0; i < 8; i++) w[i] = ((chave[4 * i] << 24) | (chave[4 * i + 1] << 16) | (chave[4 * i + 2] << 8) | chave[4 * i + 3]) >>> 0;
      let rcon = 1;
      for (let i = 8; i < 60; i++) {
        let t = w[i - 1];
        if (i % 8 === 0) { t = (sub(((t << 8) | (t >>> 24)) >>> 0) ^ (rcon << 24)) >>> 0; rcon = xtime(rcon); }
        else if (i % 8 === 4) t = sub(t);
        w[i] = (w[i - 8] ^ t) >>> 0;
      }
      return w;
    }

    // Criptografa um bloco de 16 bytes (4 palavras) e devolve 4 palavras em `saida`
    function bloco(w, a0, a1, a2, a3, saida) {
      let s0 = (a0 ^ w[0]) >>> 0, s1 = (a1 ^ w[1]) >>> 0, s2 = (a2 ^ w[2]) >>> 0, s3 = (a3 ^ w[3]) >>> 0;
      for (let r = 1; r < 14; r++) {
        const k = 4 * r;
        const t0 = Te0[s0 >>> 24] ^ Te1[(s1 >>> 16) & 255] ^ Te2[(s2 >>> 8) & 255] ^ Te3[s3 & 255] ^ w[k];
        const t1 = Te0[s1 >>> 24] ^ Te1[(s2 >>> 16) & 255] ^ Te2[(s3 >>> 8) & 255] ^ Te3[s0 & 255] ^ w[k + 1];
        const t2 = Te0[s2 >>> 24] ^ Te1[(s3 >>> 16) & 255] ^ Te2[(s0 >>> 8) & 255] ^ Te3[s1 & 255] ^ w[k + 2];
        const t3 = Te0[s3 >>> 24] ^ Te1[(s0 >>> 16) & 255] ^ Te2[(s1 >>> 8) & 255] ^ Te3[s2 & 255] ^ w[k + 3];
        s0 = t0 >>> 0; s1 = t1 >>> 0; s2 = t2 >>> 0; s3 = t3 >>> 0;
      }
      saida[0] = (((S[s0 >>> 24] << 24) | (S[(s1 >>> 16) & 255] << 16) | (S[(s2 >>> 8) & 255] << 8) | S[s3 & 255]) ^ w[56]) >>> 0;
      saida[1] = (((S[s1 >>> 24] << 24) | (S[(s2 >>> 16) & 255] << 16) | (S[(s3 >>> 8) & 255] << 8) | S[s0 & 255]) ^ w[57]) >>> 0;
      saida[2] = (((S[s2 >>> 24] << 24) | (S[(s3 >>> 16) & 255] << 16) | (S[(s0 >>> 8) & 255] << 8) | S[s1 & 255]) ^ w[58]) >>> 0;
      saida[3] = (((S[s3 >>> 24] << 24) | (S[(s0 >>> 16) & 255] << 16) | (S[(s1 >>> 8) & 255] << 8) | S[s2 & 255]) ^ w[59]) >>> 0;
    }

    // Modo CTR do WinZip: contador de 128 bits em little-endian, começando em 1
    function ctr(chave, dados) {
      const w = expandir(chave);
      const sai = new Uint8Array(dados.length);
      const ks = new Uint32Array(4);
      let c = 1;
      for (let off = 0; off < dados.length; off += 16, c++) {
        const a0 = (((c & 255) << 24) | (((c >>> 8) & 255) << 16) | (((c >>> 16) & 255) << 8) | ((c >>> 24) & 255)) >>> 0;
        bloco(w, a0, 0, 0, 0, ks);
        const n = Math.min(16, dados.length - off);
        for (let i = 0; i < n; i++) sai[off + i] = dados[off + i] ^ ((ks[i >> 2] >>> (24 - 8 * (i & 3))) & 255);
      }
      return sai;
    }
    return { ctr, bloco, expandir };
  })();

  async function cifrarAes(dados, senha) {
    const sal = crypto.getRandomValues(new Uint8Array(16));
    const base = await crypto.subtle.importKey("raw", enc.encode(senha), "PBKDF2", false, ["deriveBits"]);
    const bits = new Uint8Array(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-1", salt: sal, iterations: 1000 }, base, 66 * 8));
    const chaveEnc = bits.slice(0, 32);
    const chaveAut = bits.slice(32, 64);
    const verificacao = bits.slice(64, 66);
    const cifrado = AES.ctr(chaveEnc, dados);
    const hmac = await crypto.subtle.importKey("raw", chaveAut, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
    const mac = new Uint8Array(await crypto.subtle.sign("HMAC", hmac, cifrado)).slice(0, 10);
    const saida = new Uint8Array(16 + 2 + cifrado.length + 10);
    saida.set(sal, 0);
    saida.set(verificacao, 16);
    saida.set(cifrado, 18);
    saida.set(mac, 18 + cifrado.length);
    return saida;
  }

  // arquivos = [{ nome, dados: Uint8Array }]; cada arquivo ganha sal próprio. Devolve um Blob .zip protegido.
  async function zipSenha(arquivos, senha, progresso) {
    if (typeof senha !== "string" || senha.length === 0) throw new Error("senha");
    const extra = new Uint8Array([0x01, 0x99, 0x07, 0x00, 0x02, 0x00, 0x41, 0x45, 0x03, 0x00, 0x00]);   // AE-2, AES-256, sem compressão
    const cifrados = [];
    for (let i = 0; i < arquivos.length; i++) {
      if (progresso) progresso(i, arquivos.length);
      cifrados.push({ nome: arquivos[i].nome, dados: await cifrarAes(arquivos[i].dados, senha), aes: { extra, original: arquivos[i].dados.length } });
      await cedeVez();
    }
    return zip(cifrados, "application/zip");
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

  globalThis.Exportar = { csv, xlsx, zip: zipGenerico, zipSenha, _aes: AES };
})();
