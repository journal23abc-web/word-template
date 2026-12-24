/*
 * TplDocgen — "Templating": naskah penulis (.docx) -> dokumen baru berformat template jurnal.
 *
 *   naskah.docx ──readSource──> blok (paragraf/heading/tabel/gambar/rumus)
 *               ──mapSections──> bagian template (INTRODUCTION … REFERENCES, bagian tambahan)
 *               ──TplEngine.classify──> item (isi, sub-heading, caption, catatan, kutipan, referensi …)
 *               ──render──> OOXML berformat template ──> disisipkan ke kerangka template (src/templates/<jurnal>.docx)
 *
 * Halaman depan (judul, penulis, afiliasi, abstrak, keywords, riwayat artikel) tetap berupa placeholder di kerangka.
 * Murni JavaScript (JSZip disuntikkan), sehingga bisa diuji di Node.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TplDocgen = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const ENG = () => (typeof TplEngine !== "undefined" ? TplEngine : (typeof self !== "undefined" && self.TplEngine) || (typeof require === "function" ? require("./engine.js") : null));
  const MATH = () => (typeof TplMath !== "undefined" ? TplMath : (typeof self !== "undefined" && self.TplMath) || (typeof require === "function" ? (() => { try { return require("./math.js"); } catch (e) { return null; } })() : null));

  const META = () => (typeof TplMeta !== "undefined" ? TplMeta : (typeof self !== "undefined" && self.TplMeta) || (typeof require === "function" ? require("./meta.js") : null));

  /** Kerangka template yang tersedia (file di src/templates). */
  const SKELETONS = { jepsi: "templates/jepsi.docx", ijober: "templates/ijober.docx", pjer: "templates/pjer.docx", je3s: "templates/je3s.docx", comit: "templates/comit.docx",
    aieds: "templates/aieds.docx", aillce: "templates/aillce.docx" };
  /** info redaksi per jurnal (awalan DOI) */
  /**
   * Gaya halaman depan & isi per jurnal:
   *  front: "jepsi" (afiliasi bernomor per instansi, tanggal "Month D, YYYY", keyword per baris, To cite)
   *         "ijober" (nomor per penulis "*1", afiliasi "1,2Instansi", tanggal "dd.mm.yyyy", keyword satu baris)
   *  numberSubheads: sub-heading tingkat 2 diberi nomor "2.1" mengikuti nomor judul bagian
   *  textEquation: format rumus berupa teks biasa (bukan Equation Word)
   */
  const JOURNAL_INFO = {
    jepsi: { front: "jepsi", doiPrefix: "10.66314/jepsi",
      blankLines: { beforeTableCaption: true, afterTable: true, aroundEquation: true, afterFigureCaption: true } },
    // IJOBER: Heading 1 sudah berjarak 24 pt di atasnya, jadi tanpa baris kosong sebelum judul bagian
    // AIEDS & AILLCE (penerbit sama, 10.66053): kop di header halaman 1 "Vol. 2, No. 1, Bulan Tahun", penulis–instansi berpasangan,
    // tabel ABSTRACT | ARTICLE HISTORY (dd-mm-yyyy) / KEYWORDS (";" tanpa titik akhir), ✉ penulis korespondensi, To cite APA 7 + DOI
    aieds: { front: "aieds", doiPrefix: "10.66053/aieds", dateFormat: "DD-MM-YYYY", citeVolumeItalic: true, kwPeriod: false, corrMark: "F02A",
      blankLines: { beforeTableCaption: true, afterTable: true, aroundEquation: true, afterFigureCaption: true } },
    aillce: { front: "aieds", doiPrefix: "10.66053/aillce", dateFormat: "DD-MM-YYYY", citeVolumeItalic: true, kwPeriod: false, corrMark: "F02A",
      blankLines: { beforeTableCaption: true, afterTable: true, aroundEquation: true, afterFigureCaption: true } },
    // COMIT: tata letak seperti JEPSI (tabel ARTICLE INFO | ABSTRACT); kata kunci per baris dipisah ";" tanpa titik di akhir,
    // Article History dalam satu sel (ganti baris), "To cite this article" tanpa DOI (jurnal belum ber-DOI), header "Vol. 1 No. 1 (2026)"
    comit: { front: "jepsi", doiPrefix: "", noDoi: true, kwPeriod: false, dateFormat: "M D, YYYY", citeVolumeItalic: true,
      blankLines: { beforeTableCaption: true, afterTable: true, aroundEquation: true, afterFigureCaption: true } },
    // JE3S: kop jurnal di kotak teks halaman 1 (Vol/No/pp, DOI), header berjalan "Penulis | Jurnal, tahun, vol(no): hlm",
    // tanggal "Month D, YYYY" sebaris, "Abstract:" & "Keywords:" sebaris, "How to Cite:" (volume miring)
    je3s: { front: "je3s", doiPrefix: "10.62794/je3s", dateFormat: "M D, YYYY", citeVolumeItalic: false, keywordSep: ", ",
      blankLines: { beforeTableCaption: true, afterTable: true, aroundEquation: true, afterFigureCaption: true } },
    // PJER: kerangka & isian depan sama dengan IJOBER; tanggal "November 03, 2026"; tanpa DOI/To cite di halaman depan
    pjer: { front: "ijober", doiPrefix: "10.62794/pjer", noDoi: true, dateFormat: "M DD, YYYY", numberSubheads: true, blankBeforeSection: false, textEquation: { align: "Centered", bold: true },
      blankLines: { beforeTableCaption: true, afterTable: true, aroundEquation: true, afterFigureCaption: true } },
    ijober: { front: "ijober", numberSubheads: true, blankBeforeSection: false, textEquation: { align: "Centered", bold: true },
      blankLines: { beforeTableCaption: true, afterTable: true, aroundEquation: true, afterFigureCaption: true } },
  };

  /** data contoh: dipakai hanya untuk isian yang tidak ada di naskah dan tidak diisi manual */
  const DUMMY_JEPSI = {
    title: "Peer Mentoring, Academic Resilience, and Psychological Well-Being among First-Year University Students: A Mixed-Methods Study",
    authors: [{ name: "Amelia R. Hartono", aff: [1], corresponding: true }, { name: "Daniel K. Mensah", aff: [2] }, { name: "Nur Aisyah Putri", aff: [3] }],
    affiliations: ["Department of Educational Psychology, Faculty of Education, Universitas Cendekia Timur, Makassar, Indonesia",
      "Department of Counselling and Human Development, Westhaven University, Accra, Ghana",
      "Department of Guidance and Counselling, Lembah Hijau University, Kuala Lumpur, Malaysia"],
    affiliation: "Department of Educational Psychology, Faculty of Education, Universitas Cendekia Timur, Makassar, Indonesia",
    email: "corresponding.author@example.ac.id",
    keywords: ["Academic resilience", "First-year students", "Peer mentoring", "Psychological well-being"],
    abstract: "The transition to university places considerable academic and social demands on first-year students, yet little is known about how structured peer mentoring supports their resilience and well-being. This study examined the relationship between participation in a semester-long peer mentoring programme, academic resilience, and psychological well-being among first-year undergraduates. A convergent mixed-methods design was employed. Quantitative data were collected from 312 students using the Academic Resilience Scale and the Psychological Well-Being Scale, while qualitative data were obtained through semi-structured interviews with 18 mentees and 6 peer mentors. Regression analysis showed that mentoring engagement significantly predicted academic resilience (β = .41, p < .001) and psychological well-being (β = .33, p < .001), with academic resilience partially mediating the latter relationship. Thematic analysis identified three mechanisms: normalising academic struggle, building help-seeking confidence, and fostering a sense of belonging. The findings suggest that peer mentoring is a low-cost, scalable intervention that universities can integrate into first-year support systems. Implications for student services, mentor training, and future longitudinal research are discussed.",
    history: { received: "January 14, 2026", revised: "March 2, 2026", accepted: "April 18, 2026" },
    pages: "1–15",
  };
  const DUMMY_IJOBER = {
    title: "Digital Financial Literacy, Business Capability, and the Performance of Women-Led Micro Enterprises: Access to Finance as a Moderator",
    authors: [{ name: "Rina Kusumawardani", aff: [1], corresponding: true }, { name: "Andi Pratama Saputra", aff: [2] }],
    affiliations: ["Department of Management, Faculty of Economics and Business, Universitas Cendekia Timur, Makassar, Indonesia",
      "Department of Accounting, Faculty of Economics, Universitas Lembah Hijau, Bandung, Indonesia"],
    affiliation: "Department of Management, Faculty of Economics and Business, Universitas Cendekia Timur, Makassar, Indonesia",
    email: "corresponding.author@example.ac.id",
    keywords: ["digital financial literacy", "business capability", "access to finance", "micro enterprises", "firm performance"],
    abstract: "This study examines the associations between digital financial literacy, business capability, and the performance of women-led micro enterprises and tests whether access to finance moderates these relationships. A sequential explanatory mixed-methods design was used. Quantitative data were collected from 180 micro-enterprise owners through a structured questionnaire and analyzed using multiple linear and moderated regression analyses, followed by in-depth interviews with 10 owners to explain the statistical results. The findings show that digital financial literacy (β = 0.412, p < 0.001) and business capability (β = 0.365, p < 0.001) are positively associated with enterprise performance, while access to finance strengthens the association between business capability and performance. Qualitative evidence indicates that digital record-keeping, product innovation, and relationships with financial institutions shape how owners convert capabilities into results. This study contributes to the literature by positioning access to finance as a conditioning factor and highlights the need for integrated financial literacy and capability-building programs for micro enterprises.",
    history: { received: "January 14, 2026", revised: "March 2, 2026", accepted: "April 18, 2026" },
    pages: "1–15",
  };
  const DUMMIES = { jepsi: DUMMY_JEPSI, ijober: DUMMY_IJOBER, pjer: DUMMY_IJOBER, je3s: DUMMY_IJOBER, comit: DUMMY_JEPSI, aieds: DUMMY_JEPSI, aillce: DUMMY_JEPSI };
  const DUMMY = DUMMY_JEPSI;


  /* ------------------------------------------------------------------ */
  /*  Parser XML kecil (cukup untuk OOXML) — simpan posisi agar XML asli bisa disalin utuh */
  /* ------------------------------------------------------------------ */
  const ENT = { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" };
  const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|lt|gt|amp|quot|apos);/gi, (m, e) => {
    if (e[0] === "#") return String.fromCodePoint(e[1] === "x" || e[1] === "X" ? parseInt(e.slice(2), 16) : +e.slice(1));
    return ENT[e.toLowerCase()] || m;
  });
  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const escAttr = (s) => esc(s).replace(/"/g, "&quot;");

  function parseXml(src) {
    const rootNode = { name: "#root", attrs: {}, children: [], s: 0, e: src.length };
    const stack = [rootNode];
    const re = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<\?[\s\S]*?\?>|<!DOCTYPE[^>]*>|<\/([^\s>]+)\s*>|<([^\s/>]+)((?:\s+[^\s=/>]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/g;
    let m;
    while ((m = re.exec(src))) {
      const top = stack[stack.length - 1];
      if (m[5] != null) { top.children.push({ text: decode(m[5]) }); continue; }
      if (m[1]) { // penutup
        const n = stack.pop();
        n.e = re.lastIndex;
        if (n.name !== m[1]) { // XML rusak: cari pasangan terdekat
          while (stack.length > 1 && stack[stack.length - 1].name !== m[1]) stack.pop();
          if (stack.length > 1) stack.pop().e = re.lastIndex;
        }
        continue;
      }
      if (m[2]) {
        const attrs = {};
        const ar = /([^\s=/>]+)\s*=\s*("([^"]*)"|'([^']*)')/g;
        let a;
        while ((a = ar.exec(m[3] || ""))) attrs[a[1]] = decode(a[3] != null ? a[3] : a[4]);
        const node = { name: m[2], attrs, children: [], s: m.index, e: re.lastIndex };
        top.children.push(node);
        if (!m[4]) stack.push(node);
        continue;
      }
      if (m[0].startsWith("<![CDATA[")) top.children.push({ text: m[0].slice(9, -3) });
    }
    return rootNode;
  }
  const kids = (n, name) => (n && n.children ? n.children.filter((c) => c.name && (!name || c.name === name)) : []);
  const kid = (n, name) => (n && n.children ? n.children.find((c) => c.name === name) : null);
  const textOf = (n) => (n.text != null ? n.text : (n.children || []).map(textOf).join(""));
  function* walk(n) { if (!n || !n.children) return; for (const c of n.children) { if (c.name) { yield c; yield* walk(c); } } }
  const raw = (src, n) => src.slice(n.s, n.e);
  const onOff = (el) => !!el && !/^(0|false|off|none)$/i.test(el.attrs["w:val"] || "on");

  /* ------------------------------------------------------------------ */
  /*  Membaca naskah sumber                                              */
  /* ------------------------------------------------------------------ */
  async function readSource(zip) {
    const get = async (p) => { const f = zip.file(p); return f ? f.async("string") : null; };
    const docXml = await get("word/document.xml");
    if (!docXml) throw new Error("File ini bukan dokumen Word (.docx) yang valid.");
    const [stylesXml, relsXml, numXml] = await Promise.all([get("word/styles.xml"), get("word/_rels/document.xml.rels"), get("word/numbering.xml")]);
    // gaya: id -> {name, outline, basedOn}
    const styles = {};
    if (stylesXml) {
      const st = parseXml(stylesXml);
      for (const s of walk(st)) {
        if (s.name !== "w:style") continue;
        const id = s.attrs["w:styleId"]; if (!id) continue;
        const nm = kid(s, "w:name"), ppr = kid(s, "w:pPr"), bo = kid(s, "w:basedOn");
        const ol = ppr && kid(ppr, "w:outlineLvl");
        styles[id] = { name: nm ? nm.attrs["w:val"] : id, outline: ol ? +ol.attrs["w:val"] : null, basedOn: bo ? bo.attrs["w:val"] : null, type: s.attrs["w:type"] };
        // gaya karakter ("Strong", "Emphasis", …): tebal/miring ikut dibaca agar tidak hilang saat format ulang
        const rp = s.attrs["w:type"] === "character" && kid(s, "w:rPr");
        if (rp) { const b = kid(rp, "w:b"), i = kid(rp, "w:i"); if (b) styles[id].b = onOff(b); if (i) styles[id].i = onOff(i); }
      }
    }
    const rels = {};
    if (relsXml) for (const r of walk(parseXml(relsXml))) if (r.name === "Relationship") rels[r.attrs.Id] = { target: r.attrs.Target, type: r.attrs.Type, mode: r.attrs.TargetMode };
    const numbering = parseNumbering(numXml);
    return { zip, docXml, doc: parseXml(docXml), styles, rels, numbering };
  }

  function parseNumbering(xml) {
    const res = { nums: {}, abstract: {} };
    if (!xml) return res;
    const t = parseXml(xml);
    for (const n of walk(t)) {
      if (n.name === "w:abstractNum") {
        const lv = {};
        for (const l of kids(n, "w:lvl")) {
          const f = kid(l, "w:numFmt"), tx = kid(l, "w:lvlText"), st = kid(l, "w:start");
          lv[l.attrs["w:ilvl"]] = { fmt: f ? f.attrs["w:val"] : "decimal", text: tx ? tx.attrs["w:val"] : "%1.", start: st ? +st.attrs["w:val"] : 1 };
        }
        res.abstract[n.attrs["w:abstractNumId"]] = lv;
      } else if (n.name === "w:num") {
        const a = kid(n, "w:abstractNumId");
        res.nums[n.attrs["w:numId"]] = a ? a.attrs["w:val"] : null;
      }
    }
    return res;
  }

  const roman = (n) => { const v = [[1000, "m"], [900, "cm"], [500, "d"], [400, "cd"], [100, "c"], [90, "xc"], [50, "l"], [40, "xl"], [10, "x"], [9, "ix"], [5, "v"], [4, "iv"], [1, "i"]]; let o = ""; for (const [k, s] of v) while (n >= k) { o += s; n -= k; } return o; };
  const letter = (n) => { let o = ""; while (n > 0) { n--; o = String.fromCharCode(97 + (n % 26)) + o; n = Math.floor(n / 26); } return o; };
  function numLabel(fmt, n) {
    switch (fmt) {
      case "decimal": case "decimalZero": return String(n);
      case "lowerLetter": return letter(n);
      case "upperLetter": return letter(n).toUpperCase();
      case "lowerRoman": return roman(n);
      case "upperRoman": return roman(n).toUpperCase();
      case "bullet": return "•";
      case "none": return "";
      default: return String(n);
    }
  }

  function styleInfo(src, id) {
    let s = src.styles[id], outline = null, name = s ? s.name : id || "Normal", guard = 0;
    while (s && guard++ < 10) { if (s.outline != null) { outline = s.outline; break; } s = src.styles[s.basedOn]; }
    return { name: name || "Normal", outline };
  }

  /** Blok-blok isi naskah: {kind:'p'|'table'|'figure', …} */
  function extractBlocks(src) {
    const body = kid(kid(src.doc, "w:document"), "w:body");
    if (!body) throw new Error("Isi dokumen tidak terbaca.");
    const counters = {};
    const out = [];
    const pushBody = (n) => {
      for (const c of kids(n)) {
        if (c.name === "w:p") { const b = paraBlock(src, c, counters); if (b) out.push(b); }
        else if (c.name === "w:tbl") out.push(tableBlock(src, c, counters));
        else if (c.name === "w:sdt") pushBody(kid(c, "w:sdtContent") || { children: [] });
        else if (c.name === "w:customXml") pushBody(c);
      }
    };
    pushBody(body);
    return out;
  }

  function runFmt(rpr, src) {
    const f = { b: false, i: false, sup: false, sub: false, caps: false };
    if (!rpr) return f;
    f.b = onOff(kid(rpr, "w:b"));
    f.i = onOff(kid(rpr, "w:i"));
    const rs = kid(rpr, "w:rStyle");
    if (rs && src && src.styles) {
      let st = src.styles[rs.attrs["w:val"]], g = 0, b, i;
      while (st && g++ < 8) { if (b === undefined && st.b !== undefined) b = st.b; if (i === undefined && st.i !== undefined) i = st.i; st = st.basedOn && src.styles[st.basedOn]; }
      if (!kid(rpr, "w:b") && b !== undefined) f.b = b;
      if (!kid(rpr, "w:i") && i !== undefined) f.i = i;
    }
    f.caps = onOff(kid(rpr, "w:caps"));
    const va = kid(rpr, "w:vertAlign");
    if (va) { f.sup = va.attrs["w:val"] === "superscript"; f.sub = va.attrs["w:val"] === "subscript"; }
    return f;
  }

  /** runs + gambar + rumus dari isi paragraf */
  function collectRuns(src, p) {
    const runs = [], drawings = [], maths = [];
    const fld = []; // tumpukan field: 'code' (antara begin..separate, diabaikan) | 'result'
    const showing = () => !fld.length || fld[fld.length - 1] === "result";
    const visit = (n, link) => {
      for (const c of kids(n)) {
        switch (c.name) {
          case "w:pPr": case "w:del": case "w:moveFrom": case "w:proofErr": case "w:bookmarkStart": case "w:bookmarkEnd": case "w:commentRangeStart": case "w:commentRangeEnd": break;
          case "w:r": runNode(c, link); break;
          case "w:hyperlink": {
            const rid = c.attrs["r:id"];
            const tgt = rid && src.rels[rid] && src.rels[rid].mode === "External" ? src.rels[rid].target : "";
            visit(c, tgt || link);
            break;
          }
          case "m:oMathPara": case "m:oMath": maths.push(c); runs.push({ text: "￼", math: c }); break;
          default: if (c.children && c.children.length) visit(c, link); // ins, smartTag, sdt/sdtContent, fldSimple, customXml …
        }
      }
    };
    const runNode = (r, link) => {
      const f = runFmt(kid(r, "w:rPr"), src);
      for (const c of kids(r)) {
        switch (c.name) {
          case "w:fldChar": {
            const t = c.attrs["w:fldCharType"];
            if (t === "begin") fld.push("code");
            else if (t === "separate") { if (fld.length) fld[fld.length - 1] = "result"; }
            else if (t === "end") fld.pop();
            break;
          }
          case "w:instrText": break;
          case "w:t": if (showing()) push(textOf(c), f, link); break;
          case "w:tab": if (showing()) push("\t", f, link); break;
          case "w:br": case "w:cr": if (showing() && c.attrs["w:type"] !== "page" && c.attrs["w:type"] !== "column") push(" ", f, link); break;
          case "w:noBreakHyphen": push("-", f, link); break;
          case "w:sym": {
            const ch = parseInt(c.attrs["w:char"] || "", 16);
            if (ch && !/Wingdings|Webdings|Symbol/i.test(c.attrs["w:font"] || "")) push(String.fromCharCode(ch), f, link);
            break;
          }
          case "w:drawing": case "w:pict": case "w:object": drawings.push(raw(src.docXml, c)); break;
          case "mc:AlternateContent": {
            // pilih Choice yang berisi drawing; Fallback (VML) diabaikan
            const ch = kid(c, "mc:Choice");
            const d = ch && [...walk(ch)].find((x) => x.name === "w:drawing");
            if (d) drawings.push(raw(src.docXml, d));
            else { const fb = kid(c, "mc:Fallback"); const pi = fb && [...walk(fb)].find((x) => x.name === "w:pict"); if (pi) drawings.push(raw(src.docXml, pi)); }
            break;
          }
          default: break;
        }
      }
    };
    const push = (text, f, link) => {
      if (!text) return;
      runs.push({ text: f.caps ? text.toUpperCase() : text, b: f.b, i: f.i, sup: f.sup, sub: f.sub, link: link || "" });
    };
    visit(p, "");
    return { runs, drawings, maths };
  }

  function paraBlock(src, p, counters) {
    const ppr = kid(p, "w:pPr");
    const ps = ppr && kid(ppr, "w:pStyle");
    const sinfo = styleInfo(src, ps ? ps.attrs["w:val"] : "Normal");
    const olEl = ppr && kid(ppr, "w:outlineLvl");
    const outline = olEl ? +olEl.attrs["w:val"] : sinfo.outline;
    const { runs, drawings, maths } = collectRuns(src, p);
    // penomoran otomatis (daftar 1., a), •)
    const numPr = ppr && kid(ppr, "w:numPr");
    let label = "";
    if (numPr) {
      const numId = (kid(numPr, "w:numId") || { attrs: {} }).attrs["w:val"], ilvl = (kid(numPr, "w:ilvl") || { attrs: { "w:val": "0" } }).attrs["w:val"];
      const absId = src.numbering.nums[numId];
      const lv = absId != null && src.numbering.abstract[absId] ? src.numbering.abstract[absId][ilvl] : null;
      if (numId && numId !== "0" && lv) {
        const key = absId + ":" + ilvl;
        counters[key] = (counters[key] || lv.start - 1) + 1;
        // tingkat lebih dalam direset
        Object.keys(counters).forEach((k) => { const [a, l] = k.split(":"); if (a === absId && +l > +ilvl) delete counters[k]; });
        label = lv.fmt === "bullet" ? "•" : lv.text.replace(/%(\d)/g, (m, d) => numLabel(+d - 1 === +ilvl ? lv.fmt : "decimal", +d - 1 === +ilvl ? counters[key] : (counters[absId + ":" + (+d - 1)] || 1)));
      }
    }
    const textRuns = runs.filter((r) => !r.math);
    const text = textRuns.map((r) => r.text).join("");
    // gambar
    if (drawings.length && !text.replace(/[\s​]/g, "")) return { kind: "figure", drawings };
    // rumus tampilan: paragraf hanya berisi rumus (+ nomor "(1)")
    if (maths.length && !text.replace(/\(\s*\d+[a-z]?\s*\)|[\s\t​]/gi, "")) {
      const om = maths[0].name === "m:oMathPara" ? kid(maths[0], "m:oMath") : maths[0];
      const num = /\(\s*(\d+[a-z]?)\s*\)/i.exec(text);
      const inner = om ? src.docXml.slice(om.s + src.docXml.slice(om.s, om.e).indexOf(">") + 1, om.e - "</m:oMath>".length) : "";
      return { kind: "p", tag: "p", runs: [], math: { omml: inner, number: num ? num[1] : null } };
    }
    // rumus di dalam kalimat -> teks (Unicode)
    const M = MATH();
    const finalRuns = runs.map((r) => {
      if (!r.math) return r;
      let t = textOf(r.math);
      try { if (M && M.ommlXmlToAst && M.toUnicode) { const ast = M.ommlXmlToAst(raw(src.docXml, r.math)); if (ast) t = M.toUnicode(ast); } } catch (e) { /* teks apa adanya */ }
      return { text: t, b: false, i: false, sup: false, sub: false, link: "" };
    }).map((r) => Object.assign({}, r, { text: r.text.replace(/\t/g, " ") }));
    if (label) finalRuns.unshift({ text: label + " ", b: false, i: false, sup: false, sub: false, link: "" });
    let tag = "p";
    if (/^title\s*\d?$/i.test(sinfo.name)) tag = "title";
    else if (outline != null && outline <= 5) tag = "h" + (outline + 1);
    // "Heading 1" — juga salinan gaya hasil konversi/tempel antardokumen ("Heading 11", "Heading 21" = Heading 1/2 + akhiran 1)
    else { const hm = /^heading\s*([1-9])\d?$/i.exec(sinfo.name); if (hm) tag = "h" + hm[1]; }
    // paragraf panjang yang keliru diberi gaya judul (mis. isi abstrak bergaya Heading) tetap paragraf biasa
    if (/^h\d$/.test(tag) && text.trim().split(/\s+/).length > 40) tag = "p";
    // html: true -> tiap paragraf dianggap utuh (referensi tidak disambung dengan paragraf berikutnya)
    return { kind: "p", tag, runs: finalRuns, style: sinfo.name, html: true, drawings: drawings.length ? drawings : null };
  }

  function tableBlock(src, tbl, counters) {
    const rows = [], rich = [];
    for (const tr of kids(tbl, "w:tr")) {
      const rr = [], rt = [];
      for (const tc of kids(tr, "w:tc")) {
        const tcPr = kid(tc, "w:tcPr");
        const span = tcPr && kid(tcPr, "w:gridSpan") ? +kid(tcPr, "w:gridSpan").attrs["w:val"] : 1;
        const vm = tcPr && kid(tcPr, "w:vMerge");
        const paras = [];
        const walkCell = (n) => {
          for (const c of kids(n)) {
            if (c.name === "w:p") { const b = paraBlock(src, c, counters); if (b && b.kind === "p") paras.push(b.runs); }
            else if (c.name === "w:tbl") { const t = tableBlock(src, c, counters); t.rows.forEach((r) => paras.push([{ text: r.join(" | "), b: false, i: false }])); }
            else if (c.name === "w:sdt") walkCell(kid(c, "w:sdtContent") || { children: [] });
          }
        };
        walkCell(tc);
        rr.push(paras.map((ps) => ps.map((r) => r.text).join("")).join(" ").trim());
        rt.push({ paras, span, vMerge: vm ? (vm.attrs["w:val"] || "continue") : null });
      }
      rows.push(rr); rich.push(rt);
    }
    return { kind: "table", rows, rich };
  }

  /* ------------------------------------------------------------------ */
  /*  Pemetaan ke bagian template                                        */
  /* ------------------------------------------------------------------ */
  const KEY_RULES = [
    ["abstract", /^(abstract|abstrak)$/],
    ["keywords", /^(keywords?|key words|kata kunci)\b/],
    ["intro", /^(introduction|background|pendahuluan|latar belakang)\b/],
    ["method", /^(methods?|methodology|materials? and methods?|research (methods?|methodology|design)|metode|metodologi)\b/],
    ["rd", /^(results? and discussions?|findings and discussions?|results? & discussions?|hasil dan pembahasan)\b/],
    ["results", /^(results?|findings|hasil( penelitian)?)\b/],
    ["discussion", /^(discussions?|pembahasan)\b/],
    ["concl", /^(conclusions?|concluding remarks|kesimpulan|simpulan|penutup)\b/],
    ["ack", /^(acknowledge?ments?|aknowledgments?|ucapan terima kasih)\b/],
    ["contrib", /^(author(s'?|'s)? contributions?( statement)?|credit authorship|kontribusi penulis)\b/],
    ["ai", /^(ai disclosure|declaration of (generative )?ai|use of (generative )?ai)\b|^generative (artificial intelligence|ai)( (use|usage|statement|disclosure|declaration))?$|^(statement|declaration) on (the )?(use of )?(generative )?(artificial intelligence|ai)\b/],
    ["refs", /^(references?|bibliography|daftar pustaka|referensi|works cited|literature cited)$/],
    ["back", /^(conflicts? of interests?|competing interests?|declaration of competing|declarations?|funding|financial support|data availability|ethics?|ethical (approval|statement|considerations?)|informed consent|abbreviations|supplementary|notes?)\b/],
    ["appendix", /^(appendix|appendices|lampiran)\b/],
  ];
  const stripNum = (t) => String(t).replace(/^\s*(?:(?:\d+\.)*\d+|[IVX]{1,5}|[A-H])[.)]?\s+(?=\S)/, "").trim();
  function headingKey(text) {
    const core = stripNum(text).replace(/\s+/g, " ").trim();
    const low = core.toLowerCase().replace(/[’']/g, "'");
    const head = low.split(/\s*[:—–]\s*/)[0];
    for (const [k, re] of KEY_RULES) if (re.test(head) || re.test(low)) {
      const ci = core.search(/\s*[:—–]\s*/);
      return { key: k, core, subtitle: ci > 0 ? core.slice(ci).replace(/^\s*[:—–]\s*/, "").trim() : "" };
    }
    return { key: null, core, subtitle: "" };
  }
  const blockText = (b) => (b.kind === "p" ? b.runs.map((r) => r.text).join("").replace(/\s+/g, " ").trim() : "");
  function isHeadingLike(b) {
    if (b.kind !== "p") return false;
    if (/^h[1-6]$/.test(b.tag) || b.tag === "title") return true;
    const t = blockText(b);
    if (!t || t.length > 140 || t.split(" ").length > 16 || /[.;,]$/.test(t)) return false;
    const vis = b.runs.filter((r) => r.text.trim());
    const bold = vis.length && vis.every((r) => r.b);
    const letters = t.replace(/[^\p{L}]/gu, "");
    const caps = letters.length >= 4 && letters === letters.toUpperCase();
    return bold || caps;
  }
  const level = (b) => (/^h[1-6]$/.test(b.tag) ? +b.tag[1] : b.tag === "title" ? 0 : 9);

  /**
   * blok naskah -> { front, parts: {key: [blok]}, extras: [{title, blocks}], log }
   * Judul tingkat atas (Heading 1 / KAPITAL / nama bagian yang dikenal) memotong bagian.
   */
  function mapSections(blocks, profile) {
    const keys = profile.sections.map((s) => s.key);
    const has = (k) => keys.includes(k);
    const res = { front: [], parts: {}, extras: [], log: [], order: [], abstract: [], appendix: 0 };
    let cur = null, extra = null;
    const add = (b) => {
      if (cur === "__front") res.front.push(b);
      else if (cur === "__abstract") res.abstract.push(b);
      else if (cur === "__skip") { res.appendix++; }
      else if (cur === "__extra") extra.blocks.push(b);
      else if (cur) (res.parts[cur] = res.parts[cur] || []).push(b);
      else res.front.push(b);
    };
    const subHead = (text, tag, subtitle) => ({ kind: "p", tag: tag || "h1", runs: [{ text, b: true, i: false, sup: false, sub: false, link: "" }], synthetic: true, subtitle: !!subtitle });
    const minHeading = Math.min(9, ...blocks.filter((b) => b.kind === "p" && /^h[1-6]$/.test(b.tag) && blockText(b)).map(level));
    const isCaps = (t) => { const L = t.replace(/[^\p{L}]/gu, ""); return L.length >= 4 && L === L.toUpperCase(); };
    // ciri judul bagian utama di naskah ini (dari judul yang dikenali: Introduction, Method, Results, Conclusion, References …):
    // tingkat heading + apakah KAPITAL. Judul lain dengan ciri sama = judul tingkat atas; selebihnya sub-heading.
    const MAIN = ["intro", "method", "rd", "results", "discussion", "concl", "refs"];
    const sig = (() => {
      const cnt = new Map();
      blocks.forEach((b) => {
        if (b.kind !== "p" || !isHeadingLike(b) || b.tag === "title") return;
        const t = blockText(b), hk = headingKey(t);
        if (!hk.key || !MAIN.includes(hk.key) || /^\d+\.\d+/.test(t.trim())) return;
        const k = level(b) + "|" + (isCaps(t) ? 1 : 0);
        cnt.set(k, (cnt.get(k) || 0) + 1);
      });
      let best = null, n = 0;
      cnt.forEach((v, k) => { if (v > n || (v === n && best && +k.split("|")[0] < +best.split("|")[0])) { best = k; n = v; } });
      if (!best || n < 2) return null;
      const [l, c] = best.split("|");
      return { lvl: +l, caps: c === "1" };
    })();
    const BACK = ["ack", "back", "contrib", "ai", "refs"];
    const isTop = (b, t, hk) => {
      const lvl = level(b), caps = isCaps(t);
      // bagian penutup (Acknowledgments, Funding, Conflict of Interest …) setelah CONCLUSION selalu judul bagian, apa pun gayanya
      if (hk.key && BACK.includes(hk.key) && (cur === "concl" || cur === "__extra" || BACK.includes(cur)) && !/^\d+\.\d+/.test(t)) return true;
      if (sig) {
        if (lvl === sig.lvl && (!sig.caps || caps)) return true;
        // judul bagian yang dikenal tetapi ditulis sedikit berbeda (mis. REFERENCES tanpa gaya Heading)
        return !!(hk.key && hk.key !== "results" && hk.key !== "discussion" && !/^\d+\.\d+/.test(t) && (sig.caps ? caps : (lvl < sig.lvl || (lvl === 9 && caps))));
      }
      return lvl === minHeading || (lvl === 9 && (caps || hk.key)) || (hk.key && hk.key !== "results" && hk.key !== "discussion" && lvl <= minHeading + 1 && !/^\d+\.\d+/.test(t));
    };
    const setCur = (k, title) => { cur = k; if (!res.order.includes(k)) res.order.push(k); res.log.push(`${title} → ${(profile.sections.find((s) => s.key === k) || {}).title || k}`); };
    for (const b of blocks) {
      const t = blockText(b);
      if (b.kind === "p" && t && isHeadingLike(b)) {
        const hk = headingKey(t);
        const top = isTop(b, t, hk);
        if (b.tag === "title" && !cur) { res.front.push(b); continue; }
        if (top && hk.key) {
          const k = hk.key;
          if (k === "abstract") { cur = "__abstract"; continue; }
          if (k === "keywords") { if (cur === "__abstract" || !cur || cur === "__front") { res.abstract.push(b); continue; } }
          if (k === "appendix") { cur = "__skip"; res.log.push(`${hk.core} → dilewati (lampiran)`); continue; }
          if (k === "results" || k === "discussion") {
            if (has("rd")) { if (cur !== "rd") { cur = "rd"; if (!res.order.includes("rd")) res.order.push("rd"); } add(subHead(hk.core)); res.log.push(`${hk.core} → sub-heading di RESULTS AND DISCUSSION`); continue; }
          }
          if (k === "rd" && has("rd")) { setCur("rd", hk.core); if (hk.subtitle) add(subHead(hk.subtitle)); continue; }
          if (["intro", "method", "concl", "refs", "contrib", "ai", "ack"].includes(k) && has(k)) {
            setCur(k, hk.core);
            if (hk.subtitle && k !== "refs") add(subHead(hk.subtitle, "h1", true));
            continue;
          }
          if (k === "ack" || k === "back" || k === "contrib" || k === "ai") { // bagian penutup yang tidak ada di template -> bagian tambahan
            extra = { title: hk.core.toUpperCase(), blocks: [] };
            res.extras.push(extra); cur = "__extra"; res.log.push(`${hk.core} → bagian tambahan`);
            continue;
          }
        }
        if (top && !hk.key && cur === "concl" && (res.parts.concl || []).some((x) => x.kind === "p" && !isHeadingLike(x) && blockText(x).length > 80) && !/^\d+(\.\d+)*\.?\s/.test(t)) {
          // judul setelah isi KESIMPULAN tanpa nomor ("Availability of Data and Materials", "Complying with Ethics …")
          // = pernyataan penutup -> bagian tambahan sebelum REFERENCES, bukan sub-heading kesimpulan
          extra = { title: hk.core.toUpperCase(), blocks: [], lvl: level(b), closing: true };
          res.extras.push(extra); cur = "__extra"; res.log.push(`${hk.core} → bagian tambahan`);
          continue;
        }
        if (top && !hk.key && cur === "__extra" && extra && extra.closing && level(b) === extra.lvl && !/^\d+(\.\d+)*\.?\s/.test(t)) {
          extra = { title: hk.core.toUpperCase(), blocks: [], lvl: level(b), closing: true };
          res.extras.push(extra); res.log.push(`${hk.core} → bagian tambahan`);
          continue;
        }
        if (top && !hk.key && cur && !cur.startsWith("__")) {
          // judul tingkat atas lain: setelah METHOD -> masuk RESULTS AND DISCUSSION; selain itu sub-heading di bagian aktif
          if (cur === "method" && has("rd")) { cur = "rd"; if (!res.order.includes("rd")) res.order.push("rd"); }
          add(subHead(hk.core));
          res.log.push(`${hk.core} → sub-heading di ${(profile.sections.find((s) => s.key === cur) || {}).title || cur}`);
          continue;
        }
        if (top && !hk.key && (!cur || cur === "__front" || cur === "__abstract")) { res.front.push(b); continue; }
        if (top && !hk.key && cur === "__extra") { add(subHead(hk.core)); continue; }
      }
      if (cur === "__abstract" && b.kind === "p" && /^(keywords?|key words|kata kunci)\b/i.test(t)) { res.abstract.push(b); continue; }
      // baris lisensi halaman depan ("This is an open access article under the CC BY-SA license") bukan bagian abstrak — sudah ada di template
      if ((!cur || cur === "__front" || cur === "__abstract") && b.kind === "p" && /^(this is an open[- ]access article|this (work|article) is licensed|licensed under a creative commons)/i.test(t)) continue;
      add(b);
    }
    return res;
  }

  /* ------------------------------------------------------------------ */
  /*  OOXML berformat template                                           */
  /* ------------------------------------------------------------------ */
  const JC = { Justified: "both", Centered: "center", Left: "left", Right: "right" };
  const tw = (pt) => Math.round((+pt || 0) * 20);

  function rPrXml(profile, o) {
    const f = profile.font || "Cambria";
    const color = o.anchor ? String(profile.citeColor || "0000FF").replace("#", "") : o.link ? "0563C1" : String(o.color || profile.color || "#000000").replace("#", "");
    return `<w:rPr><w:rFonts w:ascii="${escAttr(f)}" w:hAnsi="${escAttr(f)}" w:eastAsia="${escAttr(f)}" w:cs="${escAttr(f)}"/>` +
      (o.b ? "<w:b/><w:bCs/>" : '<w:b w:val="0"/><w:bCs w:val="0"/>') + (o.i ? "<w:i/><w:iCs/>" : '<w:i w:val="0"/><w:iCs w:val="0"/>') +
      `<w:color w:val="${color}"/>` + `<w:sz w:val="${Math.round(o.size * 2)}"/><w:szCs w:val="${Math.round(o.size * 2)}"/>` +
      (o.link ? '<w:u w:val="single"/>' : "") + (o.hl ? '<w:highlight w:val="yellow"/>' : "") +
      (o.sup ? '<w:vertAlign w:val="superscript"/>' : o.sub ? '<w:vertAlign w:val="subscript"/>' : "") + "</w:rPr>";
  }
  function pPrXml(f, extra) {
    extra = extra || {};
    const ind = (f.leftIndent || f.firstIndent || f.rightIndent)
      ? `<w:ind w:left="${tw(f.leftIndent)}" w:right="${tw(f.rightIndent)}"${f.firstIndent < 0 ? ` w:hanging="${tw(-f.firstIndent)}"` : ` w:firstLine="${tw(f.firstIndent)}"`}/>`
      : '<w:ind w:left="0" w:right="0" w:firstLine="0"/>';
    return `<w:pPr>${extra.keepNext ? "<w:keepNext/>" : ""}<w:spacing w:before="${tw(f.before)}" w:after="${tw(f.after)}" w:line="${Math.round(240 * (f.line || 1))}" w:lineRule="auto"/>${ind}<w:jc w:val="${JC[f.align] || "both"}"/>${extra.rpr || ""}</w:pPr>`;
  }

  class Ctx {
    constructor(profile, src, out) { this.profile = profile; this.src = src; this.out = out; this.links = []; this.media = []; this.docPr = 900000; this.rid = 0; this.bm = 5000; this.cite = null; this.jinfo = {}; }
    linkRel(url) {
      const ex = this.links.find((l) => l.url === url);
      if (ex) return ex.id;
      const id = "rIdTpL" + (++this.rid);
      this.links.push({ id, url });
      return id;
    }
  }

  function runsXml(runs, profile, size, ctx, extra) {
    extra = extra || {};
    let x = "", open = null;
    const close = () => { if (open !== null) { x += "</w:hyperlink>"; open = null; } };
    for (const r of runs) {
      if (!r.text) continue;
      const t = r.text.replace(/\t/g, " ");
      const rx = `<w:r>${rPrXml(profile, { b: r.b, i: r.i, sup: r.sup, sub: r.sub, link: !!r.link && !r.anchor, anchor: !!r.anchor, size, hl: extra.hl })}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
      if (r.anchor) {
        if (open !== r.lg) { close(); x += `<w:hyperlink w:anchor="${escAttr(r.anchor)}" w:history="1">`; open = r.lg; }
        x += rx; continue;
      }
      close();
      if (r.link && ctx && /^https?:\/\//i.test(r.link)) x += `<w:hyperlink r:id="${ctx.linkRel(r.link)}" w:history="1">${rx}</w:hyperlink>`;
      else x += rx;
    }
    close();
    return x;
  }

  /* ------------------------------------------------------------------ */
  /*  Bookmark referensi/tabel/gambar & tautan sitasi (seperti copyedit)  */
  /* ------------------------------------------------------------------ */
  const foldName = (s) => String(s || "").normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[Đđ]/g, (c) => (c === "Đ" ? "D" : "d")).replace(/[Łł]/g, (c) => (c === "Ł" ? "L" : "l")).replace(/ß/g, "ss");
  const normName = (s) => foldName(s).toLowerCase().replace(/[^a-z]/g, "");
  /** entri daftar pustaka APA → { names: [[surname, initials]], year, title? } */
  function parseRef(t) {
    const m = /\((\d{4}[a-z]?|n\.d\.)[^)]*\)/.exec(t);
    if (!m) {
      const lead = t.split(",")[0].trim(), y = /(\d{4})/.exec(lead);
      return lead.length > 3 && lead.length < 90 ? { names: [[lead, ""]], year: y ? y[1] : "nd", title: lead, auth: lead, text: t } : null;
    }
    const auth = t.slice(0, m.index).trim();
    let names = [];
    if (/,\s*(?:\p{Lu}\.|\p{Lu}\p{Ll}?\.-)/u.test(auth)) {
      auth.replace(/\.,\s*(?:&\s*)?/g, ".\u0001").replace(/,?\s*&\s*/g, "\u0001").split("\u0001").forEach((x) => {
        x = x.trim();
        if (!x) return;
        if (x.includes(",")) names.push([x.slice(0, x.indexOf(",")).trim(), x.slice(x.indexOf(",") + 1).trim()]);
        else if (names.length && /^(?:\p{Lu}\.[-\s]?)+$/u.test(x)) return;
        else names.push([x, ""]);
      });
    } else names = [[auth.replace(/\.$/, "").trim(), ""]];
    return names.length ? { names, year: m[1], auth, text: t } : null;
  }
  function buildCiteIndex(planned) {
    const E = ENG();
    const refs = [], used = new Set();
    planned.forEach((p) => (p.items || []).forEach((it) => {
      if (it.type !== "ref") return;
      const r = parseRef(E.plain(it.runs || []).trim());
      if (r) { r.it = it; refs.push(r); }
    }));
    refs.forEach((r) => {
      // nama bookmark Word maks. 40 karakter: potong nama dulu supaya tahun & akhiran pembeda tidak terpotong
      const base = (foldName(r.names[0][0]).replace(/[^A-Za-z0-9]/g, "") || "Ref").slice(0, 28);
      const y = r.year.replace("n.d.", "nd");
      let nm = base + y;
      if (/^\d/.test(nm)) nm = "R" + nm;
      if (used.has(nm)) {
        const sec = (r.names[1] ? foldName(r.names[1][0]).replace(/[^A-Za-z0-9]/g, "") : "EtAl").slice(0, 6);
        nm = base + sec + y;
        for (let k = 2; used.has(nm) && k < 200; k++) nm = base + y + (k <= 27 ? String.fromCharCode(95 + k) : "_" + k);
      }
      used.add(nm); r.bm = nm; r.it.bookmark = nm;
    });
    const tbl = {}, fig = {};
    planned.forEach((p) => (p.items || []).forEach((it) => {
      if (it.type !== "caption") return;
      const m = /^(Table|Tabel|Figure|Fig\.|Gambar)\s+(\d+)/i.exec(E.plain(it.runs || []).trim());
      if (!m) return;
      const isT = /^tab/i.test(m[1]);
      const nm = `figtbl_${isT ? "tbl" : "fig"}_${m[2]}`;
      if (used.has(nm)) return;
      used.add(nm); it.bookmark = nm; (isT ? tbl : fig)[m[2]] = nm;
    }));
    return { refs, tbl, fig, cited: new Set(), unmatched: [], links: 0, group: 0 };
  }
  function findRef(C, first, year, initials, hint, second) {
    let c = C.refs.filter((r) => r.year === year && normName(r.names[0][0]) === normName(first));
    if (c.length > 1 && second) c = c.filter((r) => r.names[1] && normName(r.names[1][0]) === normName(second)).length ? c.filter((r) => r.names[1] && normName(r.names[1][0]) === normName(second)) : c;
    if (c.length > 1 && hint === "etal") c = c.filter((r) => r.names.length >= 3).length ? c.filter((r) => r.names.length >= 3) : c;
    if (c.length > 1 && hint === "two") c = c.filter((r) => r.names.length === 2).length ? c.filter((r) => r.names.length === 2) : c;
    if (c.length > 1 && hint === "one") c = c.filter((r) => r.names.length === 1).length ? c.filter((r) => r.names.length === 1) : c;
    if (c.length > 1 && initials) { const ini = initials.replace(/[^A-Z]/g, ""); const f = c.filter((r) => r.names[0][1].replace(/[^A-Z]/g, "").startsWith(ini)); if (f.length) c = f; }
    // singkatan penulis lembaga: "IIA" = Institute of Internal Auditors, "COSO" = Committee of Sponsoring Organizations …
    if (!c.length && /^[A-Z]{2,8}$/.test(first)) {
      const SMALL = /^(of|the|and|for|on|in|to|a|an|&)$/i;
      c = C.refs.filter((r) => {
        if (r.year !== year || r.names.length !== 1 || !/\s/.test(r.names[0][0])) return false;
        const w = r.names[0][0].split(/\s+/).filter(Boolean);
        const sig = w.filter((x) => !SMALL.test(x)).map((x) => x[0].toUpperCase()).join("");
        const all = w.map((x) => x[0].toUpperCase()).join("");
        return sig === first || (first.length >= 3 && all.startsWith(first));
      });
    }
    return c.length === 1 ? c[0] : null;
  }
  /** penulis lembaga / undang-undang / perkara: cocokkan nama lengkap (atau singkatan dalam [ ]) dengan awal entri pustaka */
  function corpFind(C, nameStr, year) {
    const ab = /\[([A-Z]{2,12})\]/.exec(nameStr);
    const key = normName(nameStr.replace(/\[[^\]]*\]/g, "").replace(/\bet al\.?$/, "").replace(/^The\s+/i, ""));
    const c = C.refs.filter((r) => {
      if (r.year !== year && !(r.title && (r.text || "").includes(year))) return false;
      const full = normName((r.auth || r.names[0][0]).replace(/^The\s+/i, "")); // "The Research Advisors" = "Research Advisors"
      if (ab && (normName(r.names[0][0]) === normName(ab[1]) || full.startsWith(normName(ab[1])))) return true;
      return key.length >= 6 && full.length >= 6 && (full === key || full.startsWith(key) || key.startsWith(full));
    });
    return c.length === 1 ? c[0] : null;
  }
  /** satu butir sitasi ("H. Crompton & Burke, 2023", "Brender et al. 2015") → bookmark atau null */
  function resolveCite(C, s, quiet) {
    s = s.replace(/,\s*(?:pp?\.|para\.)\s*[\d–-]+\s*$/, "").trim();
    const m = /^(?:see\s+(?:also\s+)?|e\.g\.,?\s*|cf\.\s*)?((?:\p{Lu}\.(?:-\p{Lu}\.)?\s)*)(.+?),?\s+(\d{4}[a-z]?|n\.d\.)$/u.exec(s);
    if (!m) return null;
    let names = m[2].trim().replace(/['’]s$/, "").replace(/(?<=s)['’]$/, ""), hint = "one", second = "";
    if (/\bet al\.?$/.test(names)) { hint = "etal"; names = names.replace(/\s*et al\.?$/, ""); }
    else if (/\s(?:&|and|dan)\s/.test(names)) {
      const k = names.split(/\s(?:&|and|dan)\s/);
      if (/,/.test(k[0])) { hint = "etal"; names = k[0].split(",")[0].trim(); second = (k[0].split(",")[1] || "").trim(); } // "Kellett, Humphrey, & Sleeth"
      else { names = k[0].trim(); second = k[1].trim().replace(/^(?:\p{Lu}\.\s)*/u, ""); hint = "two"; }
    }
    // nama keluarga dua kata ("Al Nahyan", "Muñoz Medina"); bila tak cocok, coba tanpa kata pertama ("Similarly Smith")
    let r = findRef(C, names, m[3], m[1].trim(), hint, second);
    if (!r && /\s/.test(names)) r = findRef(C, names.split(/\s+/).slice(1).join(" "), m[3], m[1].trim(), hint, second);
    if (!r) r = corpFind(C, m[2].trim().replace(/['’]s?$/, ""), m[3]);
    if (!r) { if (!quiet) C.unmatched.push(s); return null; }
    C.cited.add(r.bm);
    return r.bm;
  }
  const NM = String.raw`(?:\p{Lu}\.(?:-\p{Lu}\.)?\s)*(?:(?:van de|van der|van|von|De|de|Le|La|Al|El|Mc)\s)?\p{Lu}[\p{L}'’\-]+(?:\s\p{Lu}[\p{L}'’\-]+)?`;
  const NARR = new RegExp(String.raw`(${NM}(?:\set al\.|(?:,\s${NM})*,?\s(?:and|&|dan)\s${NM})?(?:['’]s)?)\s\((\d{4}[a-z]?|n\.d\.)((?:,\s*\d{4}[a-z]?)*)\)`, "gu"); // "Braun and Clarke (2019, 2021)": tiap tahun bertaut sendiri
  function citeSpans(text, C) {
    const out = [];
    const taken = (a) => out.some((x) => a >= x.a && a < x.b);
    if (C.ieeeNative) {
      // naskah IEEE bernomor: "[3]", "[2], [5]", "[2]–[4]", "[2, 5]", "[2–4]", "[3, p. 5]" -> bertaut ke entri bernomor
      const reN = /\[(\d+(?:\s*[,–-]\s*\d+)*)(?:,\s*(?:pp?\.|ch\.|sec\.|Fig\.|Table|eq\.)[^\]]*)?\]/g;
      let n;
      while ((n = reN.exec(text))) {
        const nums = [];
        n[1].replace(/(\d+)\s*[–-]\s*(\d+)|(\d+)/g, (x, a, b, c) => { if (c) nums.push(+c); else for (let k = +a; k <= +b && k - a < 200; k++) nums.push(k); return x; });
        if (!nums.length || !nums.every((k) => C.byNum[k])) continue; // "[5.57, 9.13]", "[0, 1]" bukan sitasi
        nums.forEach((k) => C.cited.add(C.byNum[k]));
        out.push({ a: n.index, b: n.index + n[0].length, an: C.byNum[nums[0]] });
      }
    }
    const reP = /\(([^()]*?(?:\d{4}[a-z]?|n\.d\.)(?:,\s*(?:pp?\.|para\.)\s*[\d–-]+)?)\)/g;
    let m;
    while (!C.ieeeNative && (m = reP.exec(text))) {
      const inner = m[1], s0 = m.index + 1;
      const parts = [];
      let pos = 0;
      inner.split(";").forEach((part) => {
        const a = s0 + pos; pos += part.length + 1;
        const pre = /^\s*(?:see\s+(?:also\s+)?|e\.g\.,?\s*|cf\.\s*)?/.exec(part)[0].length;
        let an;
        const my = /^(.*?,\s*)(\d{4}[a-z]?)((?:,\s*\d{4}[a-z]?)+)\s*$/.exec(part.trim());
        if (my) { an = resolveCite(C, my[1] + my[2]); my[3].split(",").map((x) => x.trim()).filter(Boolean).forEach((y) => resolveCite(C, my[1] + y, true)); }
        else an = resolveCite(C, part.trim());
        parts.push({ a: a + pre, b: a + part.replace(/\s+$/, "").length, an });
      });
      if (!parts.some((x) => x.an)) continue;
      parts.forEach((x, k) => {
        if (!x.an) return;
        out.push({ a: k === 0 ? m.index : x.a, b: k === parts.length - 1 ? m.index + m[0].length : x.b, an: x.an });
      });
    }
    NARR.lastIndex = 0;
    while (!C.ieeeNative && (m = NARR.exec(text))) {
      if (taken(m.index)) continue;
      // "Similarly, J. X. J. Chen and Zou (2026)": kata pembuka sebelum koma bukan nama penulis -> buang bertahap
      let txt = m[1], start = m.index, an = resolveCite(C, txt + ", " + m[2], true);
      while (!an && /,\s/.test(txt)) { const cut = txt.indexOf(", ") + 2; txt = txt.slice(cut); start += cut; an = resolveCite(C, txt + ", " + m[2], true); }
      // kata pembuka berhuruf besar ("In Zhang et al.’s (2025)", "As Smith (2020)") tidak ikut ditautkan
      if (an) {
        const lead = /^(?:In|As|For|While|Whereas|Although|Though|Like|Unlike|Following|According to|Both|Moreover|Similarly|Recently|Thus|However|Also|Yet|But|And|Then|Here|When|Because|Since|With|Without|By|From|On|This|These|Such|Our|Their)\s+/.exec(txt);
        if (lead && resolveCite(C, txt.slice(lead[0].length) + ", " + m[2], true) === an) start += lead[0].length;
        if (!m[3]) { out.push({ a: start, b: m.index + m[0].length, an }); continue; }
        const y1e = m.index + m[1].length + 2 + m[2].length, ex = [...m[3].matchAll(/\d{4}[a-z]?/g)];
        out.push({ a: start, b: y1e, an });
        ex.forEach((y, k) => {
          const a2 = y1e + y.index, an2 = resolveCite(C, txt + ", " + y[0]);
          if (an2) out.push({ a: a2, b: k === ex.length - 1 ? m.index + m[0].length : a2 + y[0].length, an: an2 });
        });
      } else { resolveCite(C, m[1] + ", " + m[2]); if (m[3]) [...m[3].matchAll(/\d{4}[a-z]?/g)].forEach((y) => resolveCite(C, m[1] + ", " + y[0])); }
    }
    C.refs.forEach((r) => {
      if (!r.title || C.ieeeNative) return;
      let i = text.indexOf(r.title);
      while (i >= 0) { if (!taken(i)) { out.push({ a: i, b: i + r.title.length, an: r.bm }); C.cited.add(r.bm); } i = text.indexOf(r.title, i + 1); }
    });
    const reT = /\b(Tables?|Tabel|Figures?|Fig\.|Gambar)\s(\d+)(?:\s(?:and|&|dan)\s(\d+))?/g;
    while ((m = reT.exec(text))) {
      const map = /^(tab)/i.test(m[1]) ? C.tbl : C.fig;
      const st2 = m.index + m[0].length - (m[3] ? m[3].length : 0);
      if (map[m[2]] && !taken(m.index)) out.push({ a: m.index, b: m.index + m[1].length + 1 + m[2].length, an: map[m[2]] });
      if (m[3] && map[m[3]]) out.push({ a: st2, b: st2 + m[3].length, an: map[m[3]] });
    }
    out.sort((x, y) => x.a - y.a);
    const clean = [];
    out.forEach((x) => { if (!clean.length || x.a >= clean[clean.length - 1].b) clean.push(x); });
    return clean;
  }
  /** pecah run pada batas sitasi dan tandai run bertaut (anchor + kelompok) */
  function linkRuns(runs, C) {
    if (!C || !runs || !runs.length) return runs;
    if (C.ieee) runs = ieeeRewrite(runs, C);
    const text = runs.map((r) => r.text || "").join("");
    const sp = citeSpans(text, C);
    if (!sp.length) return runs;
    const cuts = new Set([0, text.length]);
    let pos = 0;
    runs.forEach((r) => { cuts.add(pos); pos += (r.text || "").length; });
    sp.forEach((x) => { cuts.add(x.a); cuts.add(x.b); x.lg = ++C.group; });
    const cs = [...cuts].sort((a, b) => a - b);
    const starts = [];
    pos = 0;
    runs.forEach((r) => { starts.push(pos); pos += (r.text || "").length; });
    const out = [];
    for (let k = 0; k < cs.length - 1; k++) {
      const a = cs[k], b = cs[k + 1];
      if (a === b) continue;
      let ri = starts.length - 1;
      while (ri > 0 && starts[ri] > a) ri--;
      const r = runs[ri];
      const piece = Object.assign({}, r, { text: text.slice(a, b) });
      const s = sp.find((x) => a >= x.a && b <= x.b);
      if (s) { piece.anchor = s.an; piece.lg = s.lg; }
      out.push(piece);
    }
    C.links += sp.length;
    return out;
  }

  /* ------------------------------------------------------------------ */
  /*  Gaya IEEE (mis. COMIT): sitasi APA -> [n] urut kemunculan,          */
  /*  daftar pustaka APA -> IEEE bernomor                                 */
  /* ------------------------------------------------------------------ */
  /** "Wu, Y." -> "Y. Wu"; lembaga apa adanya */
  const ieeeName = ([sur, ini]) => (ini ? `${ini.replace(/\s+/g, " ").trim()} ${sur}` : sur);
  function ieeeAuthors(names) {
    const n = names.map(ieeeName).filter(Boolean);
    if (n.length > 6) return `${n[0]} et al.`;
    if (n.length <= 1) return n[0] || "";
    if (n.length === 2) return `${n[0]} and ${n[1]}`;
    return `${n.slice(0, -1).join(", ")}, and ${n[n.length - 1]}`;
  }
  /**
   * satu entri APA (runs bermiring) -> { runs IEEE, ok } ; ok=false bila bentuknya tidak dikenali (perlu dicek manual)
   * artikel: A. Author, B. Author, and C. Author, “Judul,” Jurnal, vol. 1, no. 2, pp. 3–4, 2026, doi: 10.x/y.
   * buku: A. Author, Judul. Penerbit, 2026.   bab: A. Author, “Judul bab,” in Judul buku, E. Editor, Ed. Penerbit, 2026, pp. 1–20.
   */
  /** “Judul,” — kutipan di dalam judul jadi kutip tunggal; judul yang berakhir ? / ! tanpa koma */
  const qTitle = (t) => {
    t = t.trim().replace(/[“"]([^”"]*)[”"]/g, "‘$1’");
    return /[?!]$/.test(t) ? `“${t}” ` : `“${t},” `;
  };
  function ieeeRefRuns(r, num) {
    const E = ENG();
    let runs = (r.it.runs || []).map((x) => ({ text: x.text || "", i: !!x.i }));
    let t = runs.map((x) => x.text).join("");
    if (!runs.some((x) => x.i) && E.apaAutoItalic) { runs = E.apaAutoItalic(runs).map((x) => ({ text: x.text || "", i: !!x.i })); t = runs.map((x) => x.text).join(""); }
    const ym = /\((\d{4})[a-z]?(?:,[^)]*)?\)\.?\s*|\(n\.d\.\)\.?\s*/.exec(t);
    const out = [{ text: `[${num}] ` }];
    const A = ieeeAuthors(r.names);
    if (!ym) return { runs: out.concat(runs), ok: false };
    const year = ym[1] || "n.d.";
    const off = ym.index + ym[0].length;
    let rest = t.slice(off);
    // DOI / URL di akhir
    let doi = "", url = "";
    const um = /\s*(https?:\/\/(?:dx\.)?doi\.org\/(10\.\S+?)|doi:\s*(10\.\S+?)|https?:\/\/\S+?)\.?\s*$/i.exec(rest);
    if (um) { doi = (um[2] || um[3] || "").replace(/[.,;]+$/, ""); url = doi ? "" : um[1].replace(/[.,;]+$/, ""); rest = rest.slice(0, um.index); }
    rest = rest.replace(/\s+$/, "");
    // rentang miring relatif terhadap rest
    const ital = [];
    let pos = 0;
    runs.forEach((x) => { const a = pos - off, b = pos + x.text.length - off; pos += x.text.length; if (x.i && b > 0 && a < rest.length) ital.push([Math.max(0, a), Math.min(rest.length, b)]); });
    const merged = [];
    ital.forEach(([a, b]) => { const l = merged[merged.length - 1]; if (l && a <= l[1] + 1) l[1] = Math.max(l[1], b); else merged.push([a, b]); });
    const tail = (s) => s.replace(/^[\s.,]+|[\s.,]+$/g, "");
    const fin = (parts) => {
      const o = out.concat(parts);
      const last = o[o.length - 1];
      if (last && /\.$/.test(last.text) && (url || !doi)) last.text = last.text.replace(/\.+$/, "");
      if (doi) o.push({ text: `, doi: ${doi}.` }); else if (url) o.push({ text: `. [Online]. Available: ${url}` }); else o.push({ text: "." });
      return o.filter((x) => x.text);
    };
    const firstIt = merged[0];
    if (firstIt && firstIt[0] <= 1) {
      // buku: judul miring langsung setelah tahun
      const title = tail(rest.slice(firstIt[0], firstIt[1]));
      let after = rest.slice(firstIt[1]).trim();
      const ed = /^\(([^)]*ed\.[^)]*)\)\.?\s*/i.exec(after);
      if (ed) after = after.slice(ed[0].length);
      // penerjemah/penyunting: "(M. Cole, V. John-Steiner, & S. Scribner, Eds.)." -> ", M. Cole, V. John-Steiner, and S. Scribner, Eds."
      const eds = /^\(([^)]*\bEds?\.|[^)]*\bTrans\.)\)\.?\s*/.exec(after);
      if (eds) after = after.slice(eds[0].length);
      const pub = tail(after);
      const edTxt = (ed ? ", " + ed[1] : "") + (eds ? ", " + eds[1].replace(/,?\s*&\s*/g, ", and ").replace(/\s+,/g, ",") : "");
      return { runs: fin([{ text: `${A}, ` }, { text: title, i: true }, { text: `${edTxt}${pub ? `${/\.$/.test(edTxt) ? "" : "."} ${pub}, ` : ", "}${year}` }]), ok: true };
    }
    if (firstIt) {
      const before = rest.slice(0, firstIt[0]);
      const itx = rest.slice(firstIt[0], firstIt[1]);
      const after = rest.slice(firstIt[1]);
      const ch = /^(.*?[.?!])\s+In\b\s*(.*)$/s.exec(before.trim());
      if (ch) {
        // bab buku / prosiding: "Judul bab. In A. Editor (Ed.), Judul buku (pp. 1–20). Penerbit."
        const chTitle = ch[1].replace(/\.$/, "");
        const eds = tail(ch[2]).replace(/\s*\((Eds?)\.\)\s*$/i, ", $1.").replace(/&/g, "and");
        const pp = /\((?:Vol\.\s*([^,)]+),\s*)?pp\.\s*([^)]+)\)/.exec(after);
        const pub = tail(after.replace(/\((?:Vol\.[^)]*?,\s*)?pp\.[^)]*\)/, ""));
        const head = `${pp && pp[1] ? ", vol. " + pp[1].trim() : ""}${eds ? ", " + eds : ""}`;
        return { runs: fin([{ text: `${A}, ${qTitle(chTitle)}in ` }, { text: tail(itx), i: true }, { text: `${head}${head && !/\.$/.test(head) ? "." : head ? "" : "."} ${pub ? pub + ", " : ""}${year}${pp ? ", pp. " + pp[2].trim() : ""}` }]), ok: true };
      }
      // artikel jurnal: "Judul. Jurnal, 12(3), 45–67."
      const title = before.trim().replace(/\.$/, "");
      const jv = /^(.*?)(?:,\s*(\d+))?\s*,?\s*$/.exec(itx.trim());
      const journal = tail(jv ? jv[1] : itx);
      const vol = jv && jv[2] ? jv[2] : "";
      // volume boleh di luar bagian miring: "Jurnal, 71(3), 471–497" / "Jurnal, 2021(5), Article CD012932"
      const am = (vol ? /^\s*()(?:\(([^)]+)\))?\s*,?\s*(.*)$/s : /^\s*,?\s*(\d+)?\s*(?:\(([^)]+)\))?\s*,?\s*(.*)$/s).exec(after);
      const vol2 = vol || (am && am[1]) || "";
      const no = am && am[2] ? am[2] : "";
      const pg = tail(am ? am[3] : "");
      let pages = "";
      if (/^Article\s+/i.test(pg)) pages = `Art. no. ${pg.replace(/^Article\s+/i, "")}`;
      else if (/^[A-Za-z]?\d+\s*[–-]\s*[A-Za-z]?\d+$/.test(pg)) pages = `pp. ${pg.replace(/\s*[–-]\s*/, "–")}`;
      else if (/^[A-Za-z]?\d+$/.test(pg)) pages = `Art. no. ${pg}`; // nomor artikel (e219, 13018, 101974)
      else if (pg) pages = pg;
      const bits = [vol2 && `vol. ${vol2}`, no && `no. ${no}`, pages].filter(Boolean).join(", ");
      return { runs: fin([{ text: `${A}, ${qTitle(title)}` }, { text: journal, i: true }, { text: `${bits ? ", " + bits : ""}, ${year}` }]), ok: !!title && !!journal };
    }
    // tanpa bagian miring (laporan, laman web, dll.)
    const tm = /^(.*?[.?!])\s+(.*)$/s.exec(rest);
    const title = tm ? tm[1].replace(/\.$/, "") : tail(rest);
    const src2 = tm ? tail(tm[2]) : "";
    return { runs: fin([{ text: `${A}, ${qTitle(title)}${src2 ? src2 + ", " : ""}${year}` }]), ok: false };
  }
  /** kelompok sitasi APA di teks -> pengganti IEEE: [{a, b, items: [{pre, bm, loc}], rest: [teks tak dikenal]}] */
  function ieeeSpans(text, C, quiet) {
    const out = [];
    const reP = /\(([^()]*?(?:\d{4}[a-z]?|n\.d\.)(?:,\s*(?:pp?\.|para\.)\s*[\d–-]+)?)\)/g;
    let m;
    while ((m = reP.exec(text))) {
      const items = [], rest = [];
      m[1].split(";").forEach((part) => {
        const pre = (/^\s*(?:see\s+(?:also\s+)?|e\.g\.,?\s*|cf\.\s*)/i.exec(part) || [""])[0];
        let core = part.slice(pre.length).trim();
        const loc = (/,\s*((?:pp?\.|para\.)\s*[\d–-]+)\s*$/.exec(core) || [])[1] || "";
        if (loc) core = core.replace(/,\s*(?:pp?\.|para\.)\s*[\d–-]+\s*$/, "");
        const my = /^(.*?,\s*)(\d{4}[a-z]?)((?:,\s*\d{4}[a-z]?)+)\s*$/.exec(core);
        const cands = my ? [my[1] + my[2]].concat(my[3].split(",").map((x) => x.trim()).filter(Boolean).map((y) => my[1] + y)) : [core];
        let any = false;
        cands.forEach((c, k) => { const bm = resolveCite(C, c, quiet); if (bm) { items.push({ pre: k ? "" : pre.trim(), bm, loc }); any = true; } });
        if (!any) rest.push(part.trim());
      });
      if (items.length) out.push({ a: m.index, b: m.index + m[0].length, items, rest, paren: true });
    }
    const taken = (a) => out.some((x) => a >= x.a && a < x.b);
    NARR.lastIndex = 0;
    while ((m = NARR.exec(text))) {
      if (taken(m.index)) continue;
      let txt = m[1], an = resolveCite(C, txt + ", " + m[2], true);
      while (!an && /,\s/.test(txt)) { txt = txt.slice(txt.indexOf(", ") + 2); an = resolveCite(C, txt + ", " + m[2], true); }
      if (!an) { if (!quiet) resolveCite(C, m[1] + ", " + m[2]); continue; }
      const p0 = m.index + m[1].length + 1; // posisi "(" tahun
      const items = [{ pre: "", bm: an, loc: "" }]; // "CBD (2022b, 2025)" -> "CBD [3], [7]"
      if (m[3]) [...m[3].matchAll(/\d{4}[a-z]?/g)].forEach((y) => { const a2 = resolveCite(C, txt + ", " + y[0], quiet); if (a2) items.push({ pre: "", bm: a2, loc: "" }); });
      out.push({ a: p0, b: m.index + m[0].length, items, rest: [], paren: false });
    }
    // referensi tanpa tahun yang disitasi lewat judulnya ("Equality Act 2010"): judul tetap, [n] ditambahkan sesudahnya
    C.refs.forEach((r) => {
      if (!r.title) return;
      let i = text.indexOf(r.title);
      while (i >= 0) {
        if (!taken(i) && !/^\s*\[\d/.test(text.slice(i + r.title.length))) { out.push({ a: i, b: i + r.title.length, items: [{ pre: "", bm: r.bm, loc: "" }], rest: [], keep: r.title }); if (!quiet) C.cited.add(r.bm); }
        i = text.indexOf(r.title, i + 1);
      }
    });
    return out.sort((x, y) => x.a - y.a);
  }
  /** runs dengan sitasi APA -> runs dengan [n] bertaut (dipakai di linkRuns bila C.ieee) */
  function ieeeRewrite(runs, C) {
    const text = runs.map((r) => r.text || "").join("");
    const sp = ieeeSpans(text, C, false);
    if (!sp.length) return runs;
    const styleAt = (a) => { let p = 0; for (const r of runs) { if (a < p + (r.text || "").length) return r; p += (r.text || "").length; } return runs[runs.length - 1] || {}; };
    const sliceRuns = (a, b) => {
      const o = []; let p = 0;
      runs.forEach((r) => { const t = r.text || "", s = Math.max(a, p), e = Math.min(b, p + t.length); if (e > s) o.push(Object.assign({}, r, { text: t.slice(s - p, e - p) })); p += t.length; });
      return o;
    };
    const out = [];
    let cur = 0;
    sp.forEach((x) => {
      if (x.a < cur) return;
      out.push(...sliceRuns(cur, x.a));
      if (x.keep) out.push(...sliceRuns(x.a, x.b), Object.assign({}, styleAt(x.a), { text: " ", anchor: undefined, link: undefined }));
      const base = Object.assign({}, styleAt(x.a), { i: false, sup: false, sub: false, anchor: undefined, link: undefined });
      // nomor diurutkan; >=3 nomor berurutan tanpa halaman -> rentang [n]–[m]
      const its = x.items.map((i) => Object.assign({}, i, { n: C.num[i.bm] })).filter((i) => i.n);
      const pres = [...new Set(its.map((i) => i.pre).filter(Boolean))];
      const plainN = its.filter((i) => !i.loc).sort((a, b) => a.n - b.n), withLoc = its.filter((i) => i.loc);
      const uniq = []; plainN.forEach((i) => { if (!uniq.length || uniq[uniq.length - 1].n !== i.n) uniq.push(i); });
      const groups = [];
      uniq.forEach((i) => { const g = groups[groups.length - 1]; if (g && i.n === g[g.length - 1].n + 1) g.push(i); else groups.push([i]); });
      const toks = [];
      groups.forEach((g) => { if (g.length >= 3) toks.push({ range: [g[0], g[g.length - 1]] }); else g.forEach((i) => toks.push({ one: i })); });
      withLoc.forEach((i) => toks.push({ one: i }));
      if (pres.length) out.push(Object.assign({}, base, { text: pres.join(" ") + " " }));
      toks.forEach((tk, k) => {
        if (k) out.push(Object.assign({}, base, { text: ", " }));
        if (tk.range) {
          out.push(Object.assign({}, base, { text: `[${tk.range[0].n}]`, anchor: tk.range[0].bm, lg: ++C.group }));
          out.push(Object.assign({}, base, { text: "–" }));
          out.push(Object.assign({}, base, { text: `[${tk.range[1].n}]`, anchor: tk.range[1].bm, lg: ++C.group }));
          C.links += 2;
        } else {
          out.push(Object.assign({}, base, { text: `[${tk.one.n}${tk.one.loc ? ", " + tk.one.loc : ""}]`, anchor: tk.one.bm, lg: ++C.group }));
          C.links++;
        }
      });
      if (x.rest.length) out.push(Object.assign({}, base, { text: ` (${x.rest.join("; ")})` }));
      cur = x.b;
    });
    out.push(...sliceRuns(cur, text.length));
    return out.filter((r) => r.text);
  }
  /** teks polos sebuah item (termasuk sel tabel) untuk urutan kemunculan sitasi */
  function itemTexts(it) {
    const E = ENG();
    if (it.type === "table") return (it.rich || []).flatMap((row) => row.flatMap((c) => (c.paras || []).map((ps) => E.plain(ps || []))));
    return [E.plain(it.runs || [])];
  }
  /**
   * IEEE: nomor referensi = urutan sitasi pertama di teks (referensi yang tidak disitasi di belakang),
   * daftar pustaka disusun ulang & ditulis gaya IEEE. Naskah yang sudah bernomor [n] dibiarkan.
   */
  function toIeee(planned, C) {
    const E = ENG();
    const refItems = [];
    planned.forEach((p) => (p.items || []).forEach((it) => { if (it.type === "ref") refItems.push(it); }));
    const numbered = refItems.filter((it) => /^\s*(\[\d+\]|\d+\.(?!\d))/.test(E.plain(it.runs || []))).length;
    if (!refItems.length) return { converted: false, native: false };
    if (numbered > refItems.length / 2) {
      // sudah IEEE: nomor dipertahankan, bookmark "Ref<n>" per entri, [n] di teks ditautkan
      const refs = [], byNum = {};
      refItems.forEach((it) => {
        const t = E.plain(it.runs || []);
        const m = /^\s*\[(\d+)\]|^\s*(\d+)\.(?!\d)/.exec(t);
        if (!m) { it.bookmark = undefined; return; }
        const n = +(m[1] || m[2]), bm = "Ref" + n;
        if (byNum[n]) return;
        byNum[n] = bm; it.bookmark = bm;
        const who = t.slice(m[0].length).replace(/^\s+/, "").split(/,|“|"/)[0].trim().slice(0, 40);
        const yr = (t.match(/\b(1[89]\d{2}|20\d{2})\b/g) || []).pop() || "";
        refs.push({ bm, it, names: [[`[${n}] ${who}`, ""]], year: yr, n });
      });
      C.refs = refs; C.byNum = byNum; C.ieeeNative = true; C.cited = new Set(); C.unmatched = [];
      return { converted: false, native: true, check: [] };
    }
    C.ieee = true; C.num = {};
    const order = [];
    planned.forEach((p) => (p.items || []).forEach((it) => {
      if (NO_LINK.has(it.type) && it.type !== "caption") return;
      itemTexts(it).forEach((t) => ieeeSpans(t, C, true).forEach((x) => x.items.forEach((i) => { if (!order.includes(i.bm)) order.push(i.bm); })));
    }));
    C.cited = new Set(); C.unmatched = [];
    const byBm = new Map(C.refs.map((r) => [r.bm, r]));
    const seq = order.map((bm) => byBm.get(bm)).filter(Boolean);
    C.refs.forEach((r) => { if (!seq.includes(r)) seq.push(r); });
    seq.forEach((r, k) => { C.num[r.bm] = k + 1; });
    const check = [];
    seq.forEach((r) => {
      const x = ieeeRefRuns(r, C.num[r.bm]);
      r.it.runs = x.runs; r.it.ieee = true;
      if (!x.ok) check.push(`[${C.num[r.bm]}] ${r.names[0][0]} (${r.year})`);
    });
    // susun ulang butir daftar pustaka sesuai nomor
    planned.forEach((p) => {
      if (!p.items || !p.items.some((it) => it.type === "ref")) return;
      const refs = p.items.filter((it) => it.type === "ref");
      const sorted = refs.slice().sort((a, b) => (C.num[a.bookmark] || 1e9) - (C.num[b.bookmark] || 1e9));
      let k = 0;
      p.items = p.items.map((it) => (it.type === "ref" ? sorted[k++] : it));
    });
    return { converted: true, uncited: C.refs.filter((r) => !order.includes(r.bm)).map((r) => `[${C.num[r.bm]}] ${r.names[0][0]} (${r.year})`), check };
  }
  const NO_LINK = new Set(["ref", "caption", "heading", "section", "equation", "blank", "skip"]);
  function bookmarkWrap(pXml, name, ctx) {
    if (!name || !ctx) return pXml;
    const id = ++ctx.bm;
    return pXml.replace(/(<\/w:pPr>)/, `$1<w:bookmarkStart w:id="${id}" w:name="${escAttr(name)}"/>`).replace(/<\/w:p>$/, `<w:bookmarkEnd w:id="${id}"/></w:p>`);
  }

  function paraXml(it, profile, ctx) {
    const E = ENG();
    const f = E.paraFormat(it, profile);
    let runs = E.finalRuns(it, profile);
    if (ctx && ctx.cite && !NO_LINK.has(it.type)) runs = linkRuns(runs, ctx.cite);
    const keepNext = it.type === "heading" || it.type === "section" || it.type === "caption";
    return bookmarkWrap(`<w:p>${pPrXml(f, { keepNext, rpr: rPrXml(profile, { size: f.size, b: f.bold }) })}${runsXml(runs, profile, f.size, ctx)}</w:p>`, it.bookmark, ctx);
  }
  function blankXml(profile) {
    const f = Object.assign({}, ENG().paraFormat({ type: "blank" }, profile), { before: 0, after: 0 });
    return `<w:p>${pPrXml(f, { rpr: rPrXml(profile, { size: f.size }) })}</w:p>`;
  }
  function placeholderXml(text, profile) {
    const f = ENG().paraFormat({ type: "body" }, profile);
    return `<w:p>${pPrXml(f)}${runsXml([{ text, b: false, i: false }], profile, f.size, null, {})}</w:p>`;
  }
  function sectionHeadingXml(title, sec, profile) {
    const E = ENG();
    const it = { type: "section", sec: sec || {}, runs: [{ text: title }] };
    const f = E.paraFormat(it, profile);
    const runs = E.finalRuns(it, profile);
    return `<w:p>${pPrXml(f, { keepNext: true, rpr: rPrXml(profile, { size: f.size, b: f.bold }) })}${runsXml(runs, profile, f.size, null)}</w:p>`;
  }

  function tableXml(it, profile, ctx) {
    const T = profile.table || {};
    const size = T.size || 10;
    const rich = it.rich || (it.rows || []).map((r) => r.map((c) => ({ paras: [[{ text: c }]], span: 1, vMerge: null })));
    if (!rich.length) return "";
    const n = rich.length;
    // judul kolom: 1 baris, atau 2 bila baris pertama bersel gabungan
    const width = (r) => r.reduce((a, c) => a + (c.span || 1), 0);
    const maxW = Math.max(...rich.map(width));
    const hRows = n >= 3 && rich[0].length < rich[1].length && width(rich[1]) === maxW ? 2 : 1;
    const B = (on) => (on ? '<w:top w:val="single" w:sz="4" w:space="0" w:color="000000"/>' : "");
    const cellXml = (c, r, ci) => {
      const header = r < hRows;
      const isFirst = ci === 0;
      let align = header ? (T.headerAlign || T.cellAlign || "Left") : (T.cellAlign || "Left");
      if (align === "Auto") align = header ? "Centered" : "Left";
      if (T.firstColLeft && isFirst) align = "Left";
      const f = { before: +T.cellBefore || 0, after: +T.cellAfter || 0, line: +T.cellLine || 1, align, leftIndent: 0, firstIndent: 0 };
      const borders = `<w:tcBorders>${r === 0 ? B(true) : ""}${r === hRows - 1 ? '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/>' : r === n - 1 ? '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/>' : ""}</w:tcBorders>`;
      const paras = (c.paras && c.paras.length ? c.paras : [[]]).map((runs) => {
        let rr = (runs || []).map((x) => Object.assign({}, x, { b: header ? !!T.headerBold || !!x.b : !!x.b }));
        if (ctx && ctx.cite && !header) rr = linkRuns(rr, ctx.cite);
        return `<w:p>${pPrXml(f, { rpr: rPrXml(profile, { size, b: header && T.headerBold }) })}${runsXml(rr, profile, size, ctx)}</w:p>`;
      }).join("");
      const c0 = colStart(rich[r], ci), wTw = cols.slice(c0, c0 + (c.span || 1)).reduce((a, b) => a + b, 0);
      return `<w:tc><w:tcPr><w:tcW w:w="${wTw}" w:type="dxa"/>${c.span > 1 ? `<w:gridSpan w:val="${c.span}"/>` : ""}${c.vMerge ? (c.vMerge === "restart" ? '<w:vMerge w:val="restart"/>' : "<w:vMerge/>") : ""}${borders}</w:tcPr>${paras}</w:tc>`;
    };
    // lebar kolom gaya "autofit" Word: minimum = kata terpanjang (kata tidak terpotong), lebar ideal = isi sel terpanjang dalam satu baris;
    // ruang dibagi menurut selisih ideal−minimum, total = lebar area teks
    const W = (ctx && ctx.textWidthTw) || 9026;
    const chTw = Math.round((T.size || 10) * (T.shrink ? 9 : 11)); // perkiraan lebar 1 huruf (twip); shrink: rata-rata huruf Cambria/Times sebenarnya (~0,45 em)
    const mins = Array.from({ length: maxW }, () => 600);
    const pref = Array.from({ length: maxW }, () => 600);
    rich.forEach((row) => {
      let c0 = 0;
      row.forEach((c) => {
        const sp = c.span || 1;
        const lines = (c.paras || []).map((ps) => (ps || []).map((x) => x.text || "").join("").replace(/\s+/g, " ").trim());
        const full = lines.join(" ");
        let lw = Math.max(0, ...full.split(" ").map((x) => x.length));
        if (full.length <= 12) lw = Math.max(lw, full.length); // isi pendek (angka, "7.823 (19)") tidak dipatah
        // angka statistik tanpa huruf ("[0.051, 0.279]; 0.005", "−0.12 (0.04)") juga tidak dipatah bila tidak terlalu panjang
        const numeric = full.length <= 24 && !/\p{L}{2,}/u.test(full);
        if (numeric) lw = Math.max(lw, Math.ceil(full.length * 0.9));
        const ll = Math.max(0, ...lines.map((x) => x.length));
        if (sp === 1) {
          mins[c0] = Math.max(mins[c0], Math.min(W / 3, lw * chTw * 1.12 + 300)); // + ruang huruf tebal & margin sel
          pref[c0] = Math.max(pref[c0], ll * chTw + 240);
        }
        c0 += sp;
      });
    });
    for (let k = 0; k < maxW; k++) pref[k] = Math.max(pref[k], mins[k]);
    const sumMin = mins.reduce((a, b) => a + b, 0), sumPref = pref.reduce((a, b) => a + b, 0);
    let cols;
    if (sumPref <= W && T.shrink) cols = pref.slice(); // selebar isinya, tidak direntangkan
    else if (sumPref <= W) cols = pref.map((p) => (p * W) / sumPref);
    else if (sumMin >= W) cols = mins.map((m) => (m * W) / sumMin);
    else { const d = sumPref - sumMin; cols = mins.map((m, k) => m + ((W - sumMin) * (pref[k] - m)) / d); }
    cols = cols.map((c) => Math.round(c));
    const grid = cols.map((c) => `<w:gridCol w:w="${c}"/>`).join("");
    const colStart = (row, ci) => row.slice(0, ci).reduce((a, c) => a + (c.span || 1), 0);
    const rowsXml = rich.map((row, r) => `<w:tr>${r < hRows && T.repeatHeader !== false ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${row.map((c, ci) => cellXml(c, r, ci)).join("")}</w:tr>`).join("");
    const jc = T.align === "Left" ? "left" : "center";
    // shrink (AIEDS/AILLCE): tata letak autofit (bukan fixed) & lebar tabel "auto" seperti contoh; lebar sel = perkiraan selebar isinya
    const tblW = T.shrink ? '<w:tblW w:w="0" w:type="auto"/>' : `<w:tblW w:w="${W}" w:type="dxa"/>`;
    return `<w:tbl><w:tblPr>${tblW}<w:jc w:val="${jc}"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:left w:val="nil"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders>${T.shrink ? "" : '<w:tblLayout w:type="fixed"/>'}<w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rowsXml}</w:tbl>`;
  }

  /** gambar: salin media dari naskah, ganti rId & id docPr */
  function figureXml(it, profile, ctx) {
    const E = ENG();
    const f = Object.assign({}, E.paraFormat({ type: "body" }, profile), { align: "Centered", firstIndent: 0, leftIndent: 0 });
    let x = "";
    for (const d0 of it.drawings || []) {
      let d = d0;
      if (/<c:chart\b|<dgm:relIds\b/.test(d)) { x += runsXml([{ text: "[Grafik/diagram dari naskah — sisipkan ulang di sini]" }], profile, f.size, null, { hl: true }); continue; }
      d = d.replace(/\b(r:(?:embed|link|id|pict))="([^"]+)"/g, (m, attr, rid) => {
        const rel = ctx.src.rels[rid];
        if (!rel) return m;
        if (rel.mode === "External") { const id = "rIdTpX" + (++ctx.rid); ctx.media.push({ id, external: rel.target, type: rel.type }); return `${attr}="${id}"`; }
        const id = "rIdTpM" + (++ctx.rid);
        ctx.media.push({ id, path: "word/" + rel.target.replace(/^\.\//, "").replace(/^\/word\//, ""), type: rel.type });
        return `${attr}="${id}"`;
      });
      d = d.replace(/(<wp:docPr\b[^>]*\bid=")\d+"/g, (m, a) => a + (++ctx.docPr) + '"').replace(/(<pic:cNvPr\b[^>]*\bid=")\d+"/g, (m, a) => a + "0" + '"');
      x += `<w:r>${d}</w:r>`;
    }
    return `<w:p>${pPrXml(f, { keepNext: true })}${x}</w:p>`;
  }

  function equationXml(it, profile, ctx) {
    const M = MATH(), E = ENG();
    const p = E.prepareEquation ? E.prepareEquation(it, profile) : it;
    if (M && p.eq && (p.eq.omml || p.eq.ast)) {
      try { return M.buildEquationParagraph({ omml: p.eq.omml, ast: p.eq.ast }, E.equationOptions(profile, { number: p.eq.number })); } catch (e) { /* teks */ }
    }
    const te = ctx && ctx.jinfo && ctx.jinfo.textEquation;
    if (te) {
      const f = Object.assign({}, E.paraFormat({ type: "body" }, profile), { align: te.align || "Centered", firstIndent: 0, leftIndent: 0 });
      const runs = (it.runs || []).map((r) => Object.assign({}, r, { b: te.bold ? true : r.b }));
      return `<w:p>${pPrXml(f, { rpr: rPrXml(profile, { size: f.size, b: !!te.bold }) })}${runsXml(runs, profile, f.size, ctx)}</w:p>`;
    }
    return paraXml(Object.assign({}, it, { type: "body" }), profile, ctx);
  }

  /** item satu bagian -> OOXML, dengan baris kosong sesuai template */
  function itemsXml(items, profile, ctx) {
    const L = Object.assign({}, ctx && ctx.jinfo && ctx.jinfo.blankLines, profile.layout && profile.layout.blankLines);
    const out = [];
    let lastBlank = false;
    const blank = () => { if (!lastBlank && out.length) { out.push(blankXml(profile)); lastBlank = true; } };
    const emit = (x) => { if (x) { out.push(x); lastBlank = false; } };
    for (let i = 0; i < items.length; i++) {
      const it = items[i], next = items[i + 1], prev = items[i - 1];
      if (!it || it.type === "skip") continue;
      switch (it.type) {
        case "table":
          emit(tableXml(it, profile, ctx));
          if (L.afterTable && !(next && next.type === "note")) blank();
          if (next && next.type === "table") blank(); // dua tabel tidak boleh menempel
          break;
        case "figure":
          emit(figureXml(it, profile, ctx));
          break;
        case "equation":
          if (L.aroundEquation) blank();
          emit(equationXml(it, profile, ctx));
          if (L.aroundEquation) blank();
          break;
        case "caption": {
          const isTable = /^(Table|Tabel)\b/i.test(ENG().plain(it.runs || []).trim());
          if (isTable && L.beforeTableCaption) blank();
          emit(paraXml(it, profile, ctx));
          if (!isTable && prev && prev.type === "figure" && L.afterFigureCaption) blank();
          break;
        }
        case "note":
          emit(paraXml(it, profile, ctx));
          if (prev && (prev.type === "table" || prev.type === "figure" || prev.type === "caption") && L.afterTable) blank();
          break;
        default:
          emit(paraXml(it, profile, ctx));
      }
    }
    // baris kosong di akhir bagian tidak perlu (baris kosong sebelum judul berikutnya ditambahkan terpisah)
    if (lastBlank) out.pop();
    return out.join("");
  }

  /* ------------------------------------------------------------------ */
  /*  Halaman depan: isi penanda {{TITLE}}, {{AUTHORS}}, … di kerangka    */
  /* ------------------------------------------------------------------ */
  const RPR_ORDER = ["w:rStyle", "w:rFonts", "w:b", "w:bCs", "w:i", "w:iCs", "w:caps", "w:smallCaps", "w:strike", "w:dstrike", "w:outline", "w:shadow", "w:emboss", "w:imprint", "w:noProof", "w:snapToGrid", "w:vanish", "w:webHidden", "w:color", "w:spacing", "w:w", "w:kern", "w:position", "w:sz", "w:szCs", "w:highlight", "w:u", "w:effect", "w:bdr", "w:shd", "w:fitText", "w:vertAlign", "w:rtl", "w:cs", "w:em", "w:lang", "w:eastAsianLayout", "w:specVanish", "w:oMath"];
  /** rPr dasar + bold/italic/superskrip (urutan elemen mengikuti skema Word) */
  function rprWith(inner, f) {
    const els = [];
    const re = /<(w:[A-Za-z]+)\b[^>]*?(?:\/>|>[\s\S]*?<\/\1>)/g;
    const drop = ["w:highlight"];
    if (f.b !== undefined) drop.push("w:b", "w:bCs");
    if (f.i !== undefined) drop.push("w:i", "w:iCs");
    if (f.sup || f.sub) drop.push("w:vertAlign");
    let m;
    while ((m = re.exec(inner || ""))) if (!drop.includes(m[1])) els.push([m[1], m[0]]);
    if (f.b === true) els.push(["w:b", "<w:b/>"], ["w:bCs", "<w:bCs/>"]);
    else if (f.b === false) els.push(["w:b", '<w:b w:val="0"/>'], ["w:bCs", '<w:bCs w:val="0"/>']);
    if (f.i === true) els.push(["w:i", "<w:i/>"], ["w:iCs", "<w:iCs/>"]);
    else if (f.i === false) els.push(["w:i", '<w:i w:val="0"/>'], ["w:iCs", '<w:iCs w:val="0"/>']);
    // tautan (DOI, e-mail): biru bergaris bawah bila kerangka tidak menentukan sendiri
    if (f.href) { const k = els.findIndex((e) => e[0] === "w:color" && /w:val="(000000|auto)"/.test(e[1])); if (k >= 0) els.splice(k, 1); }
    if (f.href && !els.some((e) => e[0] === "w:color" || e[0] === "w:rStyle")) els.push(["w:color", '<w:color w:val="0563C1"/>']);
    if (f.href && !els.some((e) => e[0] === "w:u" || e[0] === "w:rStyle")) els.push(["w:u", '<w:u w:val="single"/>']);
    if (f.sup) els.push(["w:vertAlign", '<w:vertAlign w:val="superscript"/>']);
    else if (f.sub) els.push(["w:vertAlign", '<w:vertAlign w:val="subscript"/>']);
    const ord = (n) => { const k = RPR_ORDER.indexOf(n); return k < 0 ? 999 : k; };
    els.sort((a, b) => ord(a[0]) - ord(b[0]));
    return els.length ? `<w:rPr>${els.map((e) => e[1]).join("")}</w:rPr>` : "";
  }
  const runX = (inner, text, f) => (text ? `<w:r>${rprWith(inner, f || {})}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>` : "");

  /** ganti penanda di kerangka. fill(token) → null (biarkan) | [paragraf] di mana tiap paragraf = [runs {text,b,i,sup,sub}] */
  function replaceToken(doc, token, paras, ctx) {
    const tk = `{{${token}}}`;
    const at = doc.indexOf(tk);
    if (at < 0) return doc;
    const pStart = Math.max(doc.lastIndexOf("<w:p>", at), doc.lastIndexOf("<w:p ", at));
    const pEnd = doc.indexOf("</w:p>", at) + 6;
    const para = doc.slice(pStart, pEnd);
    const rr = new RegExp(`<w:r\\b[^>]*>(?:(?!<w:r\\b)[\\s\\S])*?\\{\\{${token}\\}\\}[\\s\\S]*?</w:r>`).exec(para);
    if (!rr) return doc;
    const rpr = (/<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(rr[0]) || [])[1] || "";
    const out = paras.map((runs) => para.slice(0, rr.index) + runs.map((r) => (r.href && ctx
      ? `<w:hyperlink r:id="${ctx.linkRel(r.href)}" w:history="1">${runX(rpr, r.text, r)}</w:hyperlink>`
      : runX(rpr, r.text, r))).join("") + para.slice(rr.index + rr[0].length)).join("");
    return doc.slice(0, pStart) + out + doc.slice(pEnd);
  }

  /** lengkapi meta: isian kosong → data contoh. src[field] = "naskah" | "manual" | "contoh" */
  function resolveMeta(meta, opts) {
    const M = META();
    const DUMMY = DUMMIES[(opts && opts.base) || "jepsi"] || DUMMY_JEPSI;
    meta = meta || {};
    const src = Object.assign({}, meta.src || {});
    const tag = (k, has) => { if (!has) src[k] = "contoh"; else if (!src[k]) src[k] = "naskah"; };
    const r = {};
    r.title = (meta.title || "").trim(); tag("title", !!r.title); if (!r.title) r.title = DUMMY.title;
    r.authors = (meta.authors || []).filter((a) => a && a.name && a.name.trim()).map((a) => ({ name: a.name.trim(), aff: (a.aff || []).map(Number).filter((n) => n > 0), corresponding: !!a.corresponding }));
    r.affiliations = (meta.affiliations || []).map((x) => String(x || "").trim()).filter(Boolean);
    tag("authors", r.authors.length > 0);
    tag("affiliations", r.affiliations.length > 0);
    if (!r.authors.length) { r.authors = DUMMY.authors.map((a) => Object.assign({}, a)); if (!r.affiliations.length) r.affiliations = DUMMY.affiliations.slice(); }
    if (!r.affiliations.length) r.affiliations = [DUMMY.affiliation];
    // nomor afiliasi yang tidak valid → 1
    r.authors.forEach((a) => { a.aff = a.aff.filter((n) => n <= r.affiliations.length); if (!a.aff.length) a.aff = [1]; });
    if (!r.authors.some((a) => a.corresponding)) r.authors[0].corresponding = true;
    r.email = (meta.email || "").trim(); tag("email", !!r.email); if (!r.email) r.email = DUMMY.email;
    r.keywords = (meta.keywords || []).map((k) => String(k).trim()).filter(Boolean); tag("keywords", r.keywords.length > 0); if (!r.keywords.length) r.keywords = DUMMY.keywords.slice();
    r.abstract = (meta.abstract || []).filter((p) => p && p.length && p.some((x) => x.text && x.text.trim()));
    tag("abstract", r.abstract.length > 0);
    if (!r.abstract.length) r.abstract = [[{ text: DUMMY.abstract }]];
    // data redaksi (tidak dicek): pakai yang ada di naskah, sisanya contoh
    const h = meta.history || {};
    r.history = { received: h.received || DUMMY.history.received, revised: h.revised || DUMMY.history.revised, accepted: h.accepted || DUMMY.history.accepted };
    src.history = h.received || h.revised || h.accepted ? "naskah" : "contoh";
    const ed = Object.assign({}, opts && opts.editorial, meta.editorial);
    const yAcc = /(\d{4})\s*$/.exec(r.history.accepted || "");
    r.editorial = {
      year: ed.year || (opts && opts.headerInfo && opts.headerInfo.year) || (yAcc && yAcc[1]) || String(new Date().getFullYear()),
      volume: ed.volume || (opts && opts.headerInfo && opts.headerInfo.volume) || "1",
      number: ed.number || (opts && opts.headerInfo && opts.headerInfo.number) || "1",
      pages: ed.pages || DUMMY.pages,
      doi: ed.doi || "",
    };
    const jinfo = (opts && opts.journalInfo) || {};
    if (!r.editorial.doi && jinfo.noDoi) r.editorial.doi = ""; // jurnal belum ber-DOI: tidak diberi DOI contoh
    else if (!r.editorial.doi) r.editorial.doi = `https://doi.org/${jinfo.doiPrefix || "10.00000/journal"}.v${r.editorial.volume}i${r.editorial.number}.0000`;
    else if (!/^https?:/i.test(r.editorial.doi)) r.editorial.doi = "https://doi.org/" + r.editorial.doi.replace(/^doi:\s*/i, "");
    r.src = src;
    r.citeAuthors = M ? M.apaAuthors(r.authors.map((a) => a.name)) : r.authors.map((a) => a.name).join(", ");
    r.citeTitle = M ? M.sentenceCase(r.title) : r.title;
    return r;
  }

  const capFirst = (k) => (k ? k[0].toUpperCase() + k.slice(1) : k);
  const MONTHS_EN = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"];
  /** tanggal "June 1, 2026" → pola jurnal: "M D, YYYY" (bawaan), "M, DD YYYY", "M, D YYYY", "DD.MM.YYYY", "D M YYYY"; teks lain dibiarkan */
  function fmtDate(s, fmt) {
    const m = /^([A-Za-z]+)\s+(\d{1,2}),\s*(\d{4})$/.exec(String(s || "").trim());
    if (!m || !fmt) return s;
    const mi = MONTHS_EN.indexOf(m[1].toLowerCase());
    if (mi < 0) return s;
    const M = MONTHS_EN[mi][0].toUpperCase() + MONTHS_EN[mi].slice(1), d = +m[2], dd = String(d).padStart(2, "0"), y = m[3];
    return ({ "M D, YYYY": `${M} ${d}, ${y}`, "M DD, YYYY": `${M} ${dd}, ${y}`, "M, DD YYYY": `${M}, ${dd} ${y}`, "M, D YYYY": `${M}, ${d} ${y}`,
      "DD.MM.YYYY": `${dd}.${String(mi + 1).padStart(2, "0")}.${y}`, "DD-MM-YYYY": `${dd}-${String(mi + 1).padStart(2, "0")}-${y}`, "D M YYYY": `${d} ${M} ${y}` })[fmt] || s;
  }
  const dateDMY = (s) => fmtDate(s, "DD.MM.YYYY");

  function fillFront(doc, m, journalName, jinfo, ctx) {
    jinfo = jinfo || {};
    if (jinfo.front === "ijober") return fillFrontIjober(doc, m, ctx, jinfo);
    if (jinfo.front === "je3s") return fillFrontJe3s(doc, m, journalName, ctx, jinfo);
    if (jinfo.front === "aieds") return fillFrontAieds(doc, m, journalName, ctx, jinfo);
    const sameAff = m.affiliations.length;
    doc = replaceToken(doc, "TITLE", [[{ text: m.title }]]);
    const ar = [];
    m.authors.forEach((a, i) => {
      if (i) ar.push({ text: ", " });
      ar.push({ text: a.name });
      const mk = (sameAff ? a.aff.join(",") : "") + (a.corresponding ? "*" : "");
      if (mk) ar.push({ text: mk, sup: true });
    });
    doc = replaceToken(doc, "AUTHORS", [ar]);
    doc = replaceToken(doc, "AFF", m.affiliations.map((t, i) => [{ text: String(i + 1), sup: true }, { text: t }]));
    doc = replaceToken(doc, "EMAIL", [[{ text: m.email }]]);
    doc = replaceToken(doc, "KW", m.keywords.map((k, i) => [{ text: capFirst(k) + (i < m.keywords.length - 1 ? ";" : jinfo.kwPeriod === false ? "" : ".") }]));
    doc = replaceToken(doc, "ABSTRACT", m.abstract.map((p) => p.map((x) => ({ text: x.text, b: !!x.b, i: !!x.i, sup: x.sup, sub: x.sub }))));
    const df = jinfo.dateFormat || "M D, YYYY";
    doc = replaceToken(doc, "RECEIVED", [[{ text: fmtDate(m.history.received, df) }]]);
    doc = replaceToken(doc, "REVISED", [[{ text: fmtDate(m.history.revised, df) }]]);
    doc = replaceToken(doc, "ACCEPTED", [[{ text: fmtDate(m.history.accepted, df) }]]);
    const e = m.editorial;
    const t = m.citeTitle.replace(/\s+$/, "");
    doc = replaceToken(doc, "CITE", [[
      { text: `${m.citeAuthors} (${e.year}). ${t}${/[.?!]$/.test(t) ? "" : "."} ` },
      { text: journalName + (jinfo.citeVolumeItalic ? `, ${e.volume}` : ""), i: true },
      { text: `${jinfo.citeVolumeItalic ? "" : `, ${e.volume}`}(${e.number}), ${e.pages}.${e.doi ? " " + e.doi : ""}` },
    ]]);
    return doc;
  }

  /**
   * AIEDS / AILLCE (penerbit yang sama): nama penulis (tebal) lalu instansinya di baris berikut, berpasangan untuk tiap penulis;
   * ✉ (Wingdings, superskrip) di belakang penulis korespondensi; abstrak terstruktur ("Purpose –" tebal) di sel berlatar;
   * ARTICLE HISTORY "dd-mm-yyyy"; KEYWORDS satu per baris dipisah ";"; "Correspondence Author: ✉ e-mail" bertaut;
   * "To cite this article" APA 7 dengan DOI bertaut; header berjalan "Penulis │ Judul singkat…." diisi di generate().
   */
  function fillFrontAieds(doc, m, journalName, ctx, jinfo) {
    doc = replaceToken(doc, "TITLE", [[{ text: m.title }]]);
    // pasangan penulis–instansi: paragraf {{AUTHOR}} & {{AUTHORAFF}} kerangka dipakai sebagai cetakan
    const grab = (tk) => { const at = doc.indexOf(tk); if (at < 0) return null; const s0 = Math.max(doc.lastIndexOf("<w:p>", at), doc.lastIndexOf("<w:p ", at)); return { s: s0, e: doc.indexOf("</w:p>", at) + 6 }; };
    const pa = grab("{{AUTHOR}}"), pb = grab("{{AUTHORAFF}}");
    if (pa && pb && pb.s >= pa.e) {
      const ta = doc.slice(pa.s, pa.e), tb = doc.slice(pb.s, pb.e), mid = doc.slice(pa.e, pb.s);
      const nameRpr = (/<w:rPr>([\s\S]*?)<\/w:rPr>/.exec((/<w:r\b[^>]*>(?:(?!<w:r\b)[\s\S])*?\{\{AUTHOR\}\}/.exec(ta) || [""])[0]) || [])[1] || "";
      const fonts = (/<w:rFonts[^>]*\/>/.exec(nameRpr) || [""])[0], sz = (/<w:sz w:val="\d+"\/>/.exec(nameRpr) || [""])[0];
      const mark = jinfo.corrMark || "F02A";
      const symRun = `<w:r><w:rPr>${fonts}<w:b w:val="0"/><w:bCs w:val="0"/>${sz}${sz.replace("w:sz", "w:szCs")}<w:vertAlign w:val="superscript"/></w:rPr><w:sym w:font="Wingdings" w:char="${mark}"/></w:r>`;
      const out = m.authors.map((a) => {
        let x = replaceToken(ta, "AUTHOR", [[{ text: a.name }]]);
        if (a.corresponding) x = x.replace(/<\/w:p>$/, symRun + "</w:p>");
        const aff = a.aff.map((n) => m.affiliations[n - 1]).filter(Boolean).join("; ");
        return x + replaceToken(tb, "AUTHORAFF", [[{ text: aff }]]);
      }).join("");
      doc = doc.slice(0, pa.s) + out + mid.replace(/<w:p\b[^>]*>(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/g, (p) => (p.replace(/<[^>]+>/g, "").trim() ? p : "")) + doc.slice(pb.e);
    }
    // abstrak terstruktur: label "Purpose –" dll. tebal
    const LAB = /^\s*((?:Purpose|Aims?|Objectives?|Background|Design\/methodology\/approach|Methodology|Methods?|Design|Approach|Findings|Results|Research limitations(?:\/implications)?|Limitations|Practical implications|Social implications|Implications|Originality(?:\/value)?|Value|Novelty|Conclusions?)\s*[–—:-])\s*/i;
    doc = replaceToken(doc, "ABSTRACT", m.abstract.map((p) => {
      const runs = p.map((x) => ({ text: x.text, b: !!x.b, i: !!x.i, sup: x.sup, sub: x.sub }));
      const t = runs.map((r) => r.text).join("");
      const lm = LAB.exec(t);
      if (!lm || runs.some((r) => r.b && r.text.trim())) return runs;
      const lab = lm[1].replace(/\s*[–—:-]$/, " –");
      let cut = lm[0].length; const rest = [];
      runs.forEach((r) => { if (cut >= r.text.length) { cut -= r.text.length; return; } rest.push(Object.assign({}, r, { text: r.text.slice(cut) })); cut = 0; });
      return [{ text: lab, b: true }, { text: " " }].concat(rest);
    }));
    const df = jinfo.dateFormat || "DD-MM-YYYY";
    doc = replaceToken(doc, "RECEIVED", [[{ text: fmtDate(m.history.received, df) }]]);
    doc = replaceToken(doc, "REVISED", [[{ text: fmtDate(m.history.revised, df) }]]);
    doc = replaceToken(doc, "ACCEPTED", [[{ text: fmtDate(m.history.accepted, df) }]]);
    doc = replaceToken(doc, "KW", m.keywords.map((k, i) => [{ text: capFirst(k) + (i < m.keywords.length - 1 ? ";" : jinfo.kwPeriod === false ? "" : ".") }]));
    doc = replaceToken(doc, "EMAIL", [[{ text: m.email, href: "mailto:" + m.email }]], ctx);
    const e = m.editorial;
    const t = m.citeTitle.replace(/\s+$/, "");
    const cite = [
      { text: `${m.citeAuthors} (${e.year}). ${t}${/[.?!]$/.test(t) ? "" : "."} ` },
      { text: journalName + (jinfo.citeVolumeItalic !== false ? `, ${unpad(e.volume)}` : ""), i: true },
      { text: `${jinfo.citeVolumeItalic !== false ? "" : `, ${unpad(e.volume)}`}(${unpad(e.number)}), ${e.pages}.${e.doi ? " " : ""}` },
    ];
    if (e.doi) cite.push({ text: e.doi, href: e.doi });
    doc = replaceToken(doc, "CITE", [cite], ctx);
    return doc;
  }
  /** judul singkat header berjalan AIEDS: huruf kalimat, ±45 karakter, diakhiri "…." */
  function runTitle(m) {
    const M = META();
    const t = (M && M.sentenceCase ? M.sentenceCase(m.title) : m.title).replace(/\s+/g, " ").trim();
    if (t.length <= 50) return t;
    const w = t.split(" "); let o = "";
    for (const x of w) { if ((o + " " + x).trim().length > 45) break; o = (o + " " + x).trim(); }
    return o.replace(/[,:;–-]+$/, "") + "….";
  }

  /** penulis untuk header berjalan: "Wicaksono & Leniwati", "Wicaksono et al.", "Wicaksono" */
  function runAuthors(m) {
    const M = META();
    const sur = (n) => (M ? M.apaName(n).split(",")[0] : String(n).trim().split(/\s+/).pop());
    const a = m.authors.map((x) => sur(x.name));
    return a.length >= 3 ? `${a[0]} et al.` : a.join(" & ");
  }
  const pad2 = (x) => (/^\d$/.test(String(x)) ? "0" + x : String(x));
  const unpad = (x) => String(x).replace(/^0+(?=\d)/, "");
  /** afiliasi dikelompokkan dengan nomor penulisnya (IJOBER, JE3S) */
  function groupedAffs(m) {
    const order = [];
    m.authors.forEach((a) => a.aff.forEach((n) => { if (!order.includes(n)) order.push(n); }));
    m.affiliations.forEach((_, i) => { if (!order.includes(i + 1)) order.push(i + 1); });
    return order.map((n) => {
      const nums = m.authors.map((a, i) => (a.aff.includes(n) ? i + 1 : 0)).filter(Boolean);
      return nums.length ? [{ text: nums.join(","), sup: true }, { text: m.affiliations[n - 1] }] : [{ text: m.affiliations[n - 1] }];
    });
  }

  /**
   * JE3S: judul (kotak teks kop jurnal tetap), "Nama1*, Nama2", "1,2Instansi", e-mail bertaut, Received/Revised/Accepted sebaris,
   * "Abstract:" sebaris (abstrak satu paragraf), "Keywords:" dipisah koma, "How to Cite:" APA (nama jurnal & volume miring, DOI bertaut),
   * kop halaman 1: Vol./No./pp. & DOI; header berjalan diisi di generate().
   */
  function fillFrontJe3s(doc, m, journalName, ctx, jinfo) {
    const df = jinfo.dateFormat || "M D, YYYY", e = m.editorial;
    doc = replaceToken(doc, "TITLE", [[{ text: m.title }]]);
    const ar = [];
    m.authors.forEach((a, i) => {
      if (i) ar.push({ text: ", " });
      ar.push({ text: a.name });
      ar.push({ text: String(i + 1) + (a.corresponding ? "*" : ""), sup: true });
    });
    doc = replaceToken(doc, "AUTHORS", [ar]);
    doc = replaceToken(doc, "AFF", groupedAffs(m));
    doc = replaceToken(doc, "EMAIL", [[{ text: m.email, href: "mailto:" + m.email }]], ctx);
    doc = replaceToken(doc, "RECEIVED", [[{ text: fmtDate(m.history.received, df) }]]);
    doc = replaceToken(doc, "REVISED", [[{ text: fmtDate(m.history.revised, df) }]]);
    doc = replaceToken(doc, "ACCEPTED", [[{ text: fmtDate(m.history.accepted, df) }]]);
    // abstrak satu paragraf setelah label "Abstract:" (abstrak terstruktur digabung, label tetap bold)
    const abs = [];
    m.abstract.forEach((p, k) => { if (k) abs.push({ text: " " }); p.forEach((x) => abs.push({ text: x.text, b: !!x.b, i: !!x.i, sup: x.sup, sub: x.sub })); });
    doc = replaceToken(doc, "ABSTRACT", [abs]);
    doc = replaceToken(doc, "KWLINE", [[{ text: m.keywords.map(capFirst).join(jinfo.keywordSep || ", ") }]]);
    const t = m.citeTitle.replace(/\s+$/, "");
    doc = replaceToken(doc, "CITE", [[
      { text: `${m.citeAuthors} (${e.year}). ${t}${/[.?!]$/.test(t) ? "" : "."} ` },
      { text: journalName + (jinfo.citeVolumeItalic !== false ? `, ${unpad(e.volume)}` : ""), i: true },
      { text: `${jinfo.citeVolumeItalic !== false ? "" : `, ${unpad(e.volume)}`}(${unpad(e.number)}), ${e.pages}. ` },
      { text: e.doi, href: e.doi },
    ]], ctx);
    // kop jurnal di kotak teks (ada dua salinan: DrawingML & VML cadangan)
    doc = doc.replace(/Vol\.\s*\d+,\s*No\.\s*\d+,\s*([^<,]+),\s*pp\.\s*\{\{PAGES\}\}/g, (x, my) => `Vol. ${esc(pad2(unpad(e.volume)))}, No. ${esc(pad2(unpad(e.number)))}, ${my}, pp. ${esc(e.pages.replace(/–/g, "-"))}`)
      .replace(/\{\{PAGES\}\}/g, esc(e.pages.replace(/–/g, "-"))).replace(/\{\{DOI\}\}/g, esc(e.doi));
    return doc;
  }

  /**
   * IJOBER: penulis bernomor urut ("Nama*1, Nama2"), afiliasi dikelompokkan dengan nomor penulisnya
   * ("1,2Universitas …"), "*e-mail: …" bertaut mailto, tanggal "dd.mm.yyyy", keywords satu baris dipisah "; ".
   */
  function fillFrontIjober(doc, m, ctx, jinfo) {
    const df = (jinfo && jinfo.dateFormat) || "DD.MM.YYYY";
    doc = replaceToken(doc, "TITLE", [[{ text: m.title }]]);
    const ar = [];
    m.authors.forEach((a, i) => {
      if (i) ar.push({ text: ", " });
      ar.push({ text: a.name });
      ar.push({ text: (a.corresponding ? "*" : "") + String(i + 1), sup: true });
    });
    doc = replaceToken(doc, "AUTHORS", [ar]);
    // afiliasi berurutan menurut kemunculan pertama; nomor = nomor penulis yang berafiliasi di sana
    const order = [];
    m.authors.forEach((a) => a.aff.forEach((n) => { if (!order.includes(n)) order.push(n); }));
    m.affiliations.forEach((_, i) => { if (!order.includes(i + 1)) order.push(i + 1); });
    const lines = order.map((n) => {
      const nums = m.authors.map((a, i) => (a.aff.includes(n) ? i + 1 : 0)).filter(Boolean);
      return nums.length ? [{ text: nums.join(","), sup: true }, { text: m.affiliations[n - 1] }] : [{ text: m.affiliations[n - 1] }];
    });
    doc = replaceToken(doc, "AFF", lines);
    doc = replaceToken(doc, "EMAIL", [[{ text: m.email, href: "mailto:" + m.email }]], ctx);
    doc = replaceToken(doc, "RECEIVED", [[{ text: fmtDate(m.history.received, df) }]]);
    doc = replaceToken(doc, "REVISED", [[{ text: fmtDate(m.history.revised, df) }]]);
    doc = replaceToken(doc, "ACCEPTED", [[{ text: fmtDate(m.history.accepted, df) }]]);
    doc = replaceToken(doc, "ABSTRACT", m.abstract.map((p) => p.map((x) => ({ text: x.text, b: !!x.b, i: !!x.i, sup: x.sup, sub: x.sub }))));
    doc = replaceToken(doc, "KWLINE", [[{ text: m.keywords.join("; ") }]]);
    return doc;
  }

  /** info terbitan dari header kerangka: "Vol. 2 No. 2 (2026)" */
  async function headerInfo(zip) {
    const names = Object.keys(zip.files).filter((n) => /^word\/header\d*\.xml$/.test(n)).concat(["word/document.xml"]);
    for (const n of names) {
      if (!zip.file(n)) continue;
      const t = (await zip.file(n).async("string")).replace(/<[^>]+>/g, "").replace(/\{\{[A-Z0-9]+\}\}/g, "");
      const m = /Vol(?:ume)?\.?\s*(\d+)\s*,?\s*N(?:o|omor|umber)\.?\s*(\d+)\s*\(?\s*(\d{4})?/i.exec(t);
      if (m) {
        const y = m[3] || ((/\b(20\d{2}|19\d{2})\b/.exec(t.slice(m.index, m.index + 60)) || [])[1]) || "";
        return { volume: unpad(m[1]), number: unpad(m[2]), year: y };
      }
    }
    return {};
  }

  /**
   * Periksa naskah sebelum dibuat: data halaman depan + bagian template yang ada/tidak ada.
   * opts: { source, profile, JSZip } → { meta, sections:[{key,title,found,blocks}], extras, log, analysis }
   */
  /**
   * Naskah yang menaruh semua tabel/gambar di akhir (setelah kesimpulan): tiap tabel/gambar (beserta caption & catatan/sumbernya)
   * dipindah ke sesudah paragraf yang pertama kali menyebut "Table n" / "Figure n". Yang tidak disebut tetap di tempatnya.
   */
  function relocateFloats(map, profile) {
    const order = profile.sections.map((x) => x.key).filter((k) => map.parts[k] && map.parts[k].length && k !== "refs");
    const lastKey = order.filter((k) => !["ack", "back", "contrib", "ai"].includes(k)).pop();
    if (!lastKey) return 0;
    const cap = (b) => { const m = b.kind === "p" && /^(Table|Figure|Fig\.)\s*(\d+)\s*[.:|–-]/i.exec(blockText(b)); return m ? (/^t/i.test(m[1]) ? "Table " : "Figure ") + m[2] : null; };
    const isNoteB = (b) => b.kind === "p" && /^(Source|Sources|Note|Notes|Sumber|Keterangan)\b\s*[.:]/i.test(blockText(b));
    const isEmpty = (b) => b.kind === "p" && !blockText(b);
    const part = map.parts[lastKey];
    // kumpulan float di ekor bagian terakhir
    let i = part.length;
    while (i > 0) { const b = part[i - 1]; if (b.kind === "table" || b.kind === "figure" || cap(b) || isNoteB(b) || isEmpty(b)) i--; else break; }
    const tail = part.slice(i);
    if (!tail.some((b) => b.kind === "table" || b.kind === "figure")) return 0;
    // bagi menjadi unit: [caption] tabel/gambar [catatan…]
    const units = [];
    let u = null;
    tail.forEach((b) => {
      if (isEmpty(b)) return;
      if (cap(b) && (!u || u.obj)) { u = { label: cap(b), blocks: [b], obj: false }; units.push(u); return; }
      if (b.kind === "table" || b.kind === "figure") { if (!u || u.obj) { u = { label: null, blocks: [], obj: false }; units.push(u); } u.blocks.push(b); u.obj = true; return; }
      if (u) u.blocks.push(b);
    });
    let moved = 0;
    const keep = [];
    const after = new Map(); // blok paragraf -> unit yang disisipkan sesudahnya
    units.forEach((un) => {
      if (!un.label || !un.obj) { keep.push(...un.blocks); return; }
      const re = new RegExp(`\\b${un.label.replace(" ", "s?\\.?\\s*")}\\b(?!\\.\\d)`, "i");
      let host = null;
      for (const k of order) {
        for (const b of map.parts[k]) {
          if (k === lastKey && part.indexOf(b) >= i) break;
          if (b.kind === "p" && !cap(b) && !isHeadingLike(b) && re.test(blockText(b))) { host = b; break; }
        }
        if (host) break;
      }
      if (!host) { keep.push(...un.blocks); return; }
      if (!after.has(host)) after.set(host, []);
      after.get(host).push(un);
      moved++;
    });
    if (!moved) return 0;
    map.parts[lastKey] = part.slice(0, i).concat(keep);
    for (const k of order) {
      const out = [];
      map.parts[k].forEach((b) => { out.push(b); (after.get(b) || []).forEach((un) => out.push(...un.blocks)); });
      map.parts[k] = out;
    }
    map.log.push(`${moved} tabel/gambar dari akhir naskah dipindah ke sesudah paragraf yang pertama menyebutnya`);
    return moved;
  }

  async function analyze(opts) {
    const JSZip = opts.JSZip || (typeof self !== "undefined" && self.JSZip) || (typeof require === "function" ? require("jszip") : null);
    const srcZip = opts.source instanceof JSZip ? opts.source : await JSZip.loadAsync(opts.source);
    const src = await readSource(srcZip);
    const blocks = extractBlocks(src);
    const map = mapSections(blocks, opts.profile);
    map.moved = relocateFloats(map, opts.profile);
    const meta = META().extractMeta(map);
    const sections = opts.profile.sections.filter((s) => s.kind !== "abstract").map((s) => {
      const b = map.parts[s.key] || [];
      return { key: s.key, title: s.title, kind: s.kind, found: b.length > 0, blocks: b.filter((x) => x.kind !== "p" || blockText(x)).length };
    });
    return { meta, sections, extras: map.extras.map((x) => ({ title: x.title, blocks: x.blocks.length })), log: map.log, analysis: { srcZip, src, blocks, map } };
  }

  /** Flat OPC (hasil body.getOoxml() Word) → JSZip berisi bagian-bagian paket, untuk dibaca seperti .docx */
  function fromFlatOpc(xml, JSZip) {
    const zip = new JSZip();
    const re = /<pkg:part\b([^>]*)>([\s\S]*?)<\/pkg:part>/g;
    let m;
    while ((m = re.exec(xml))) {
      const name = (/pkg:name="([^"]+)"/.exec(m[1]) || [])[1];
      if (!name) continue;
      const path = name.replace(/^\//, "");
      const x = /<pkg:xmlData>([\s\S]*?)<\/pkg:xmlData>/.exec(m[2]);
      if (x) { zip.file(path, '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' + x[1].trim()); continue; }
      const b = /<pkg:binaryData>([\s\S]*?)<\/pkg:binaryData>/.exec(m[2]);
      if (b) zip.file(path, b[1].replace(/\s+/g, ""), { base64: true });
    }
    return zip;
  }

  /** teks isian manual → blok paragraf (baris kosong / baris baru = paragraf baru) */
  function textToBlocks(text) {
    return String(text || "").split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => ({ kind: "p", tag: "p", runs: [{ text: l, b: false, i: false, sup: false, sub: false, link: "" }], html: true }));
  }

  /* ------------------------------------------------------------------ */
  /*  Rakit dokumen                                                      */
  /* ------------------------------------------------------------------ */
  /**
   * opts: { source: ArrayBuffer|Uint8Array|JSZip, skeleton: ArrayBuffer|Uint8Array|JSZip, profile, JSZip }
   * return { zip (JSZip), report }
   */
  const normHead = (t) => String(t || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  /**
   * Sub-heading tingkat 2 diberi nomor "N.M" (N = nomor judul bagian), tingkat 3 tanpa nomor.
   * Nomor bawaan naskah dibuang lalu diberi ulang, karena bagian naskah bisa digabung/dipindah.
   * Bila sebagian sub-heading naskah bernomor ("3.5 …") dan sebagian tidak ("Theme 1: …"), yang tidak bernomor
   * setelah sub-heading bernomor dianggap tingkat 3.
   */
  function numberSubheads(items, secNo, synth) {
    const E = ENG();
    const NUMRE = /^\s*(\d+(?:\.\d+)*)\.?\s+(?=\S)/;
    const heads = items.filter((i) => i.type === "heading");
    if (!heads.length) return;
    const txt = (h) => E.plain(h.runs || []).trim();
    const nums = heads.map((h) => NUMRE.exec(txt(h)));
    const isSynth = (h) => synth && synth.has(normHead(txt(h).replace(NUMRE, "")));
    const numbered = nums.filter(Boolean);
    if (numbered.length) {
      const minD = Math.min(...numbered.map((m) => m[1].split(".").length));
      // judul bagian naskah yang digabung ke bagian template (sintetis) = induk; sub-heading bernomornya jadi tingkat 3
      // Nomor tingkat satu ("4. Discussion") = bekas judul bagian naskah -> setara dengan judul sintetis (tingkat 2),
      // nomor di bawahnya ("4.1 …") tingkat 3. Bila semua bernomor tingkat dua ("2.1 …"), yang di bawah judul sintetis jadi tingkat 3.
      let seen = false, under = false;
      heads.forEach((h, k) => {
        if (isSynth(h)) { h.level = 2; seen = false; under = true; return; }
        const m = nums[k];
        if (m) {
          const d = m[1].split(".").length;
          h.level = minD === 1 ? (d === 1 ? 2 : 3) : (d <= minD && !under ? 2 : 3);
          seen = true;
        } else if (numbered.length < heads.length) h.level = seen || under ? 3 : 2;
      });
    }
    else if (heads.length > 2 && heads.every((h) => h.level === 2)) {
      // naskah tanpa nomor & tanpa gaya Heading: judul yang langsung diikuti judul lain = induk (tingkat 2),
      // judul sesudahnya tingkat 3 sampai induk berikutnya; judul umum (Hypothesis Development, Research Objectives …) selalu tingkat 2
      const GENERIC = /^(research (objectives?|questions?|gap|context)|hypothes[ie]s(\s+development)?|literature review|theoretical (framework|background|review)|conceptual framework|novelty|(novel )?contributions?|results?|discussions?|limitations?|implications?|findings|overview|background)\b/i;
      const live = items.filter((i) => i.type !== "skip" && i.type !== "blank");
      const parent = (h) => { const k = live.indexOf(h); return k >= 0 && live[k + 1] && live[k + 1].type === "heading"; };
      if (heads.some(parent)) {
        let inGroup = false;
        heads.forEach((h) => {
          if (isSynth(h) || GENERIC.test(txt(h))) { h.level = 2; inGroup = parent(h); return; }
          if (parent(h)) { h.level = 2; inGroup = true; return; }
          h.level = inGroup ? 3 : 2;
        });
      }
    }
    let n = 0;
    heads.forEach((h, k) => {
      let runs = (h.runs || []).map((r) => Object.assign({}, r));
      const m = nums[k];
      if (m) {
        let cut = m[0].length;
        runs = runs.map((r) => { const L = r.text.length; if (cut <= 0) return r; const nr = Object.assign({}, r, { text: r.text.slice(Math.min(cut, L)) }); cut -= L; return nr; }).filter((r) => r.text);
      }
      if (h.level === 2) { n++; runs.unshift(Object.assign({}, runs[0] || { b: true }, { text: `${secNo}.${n} `, sup: false, sub: false })); }
      h.runs = runs;
    });
  }

  async function generate(opts) {
    const JSZip = opts.JSZip || (typeof self !== "undefined" && self.JSZip) || (typeof require === "function" ? require("jszip") : null);
    if (!JSZip) throw new Error("Pustaka JSZip tidak tersedia.");
    const E = ENG();
    const profile = opts.profile;
    const A = opts.analysis || (await analyze({ source: opts.source, profile, JSZip })).analysis;
    const { srcZip, src } = A;
    // salinan peta bagian, supaya isian manual tidak mengubah hasil analisis
    const map = Object.assign({}, A.map, { parts: Object.assign({}, A.map.parts) });
    Object.entries(opts.manualSections || {}).forEach(([k, t]) => { const b = textToBlocks(t); if (b.length && !(map.parts[k] && map.parts[k].length)) map.parts[k] = b; });
    const out = opts.skeleton instanceof JSZip ? opts.skeleton : await JSZip.loadAsync(opts.skeleton);
    const ctx = new Ctx(profile, src, out);
    {
      const sk = await out.file("word/document.xml").async("string");
      const pg = /<w:pgSz\b[^>]*w:w="(\d+)"/.exec(sk), mar = /<w:pgMar\b[^>]*>/.exec(sk);
      const lr = mar ? [/w:left="(\d+)"/.exec(mar[0]), /w:right="(\d+)"/.exec(mar[0])] : [];
      if (pg && lr[0] && lr[1]) ctx.textWidthTw = +pg[1] - +lr[0][1] - +lr[1][1];
    }
    // jurnal tambahan (dari file contoh) memakai aturan tata letak dasarnya + info sendiri (mis. awalan DOI)
    const jinfo = Object.assign({}, JOURNAL_INFO[opts.base], opts.journalInfo);
    const metaIn = opts.meta || META().extractMeta(map);
    const meta = resolveMeta(metaIn, { editorial: opts.editorial, headerInfo: await headerInfo(out), journalInfo: jinfo, base: opts.base });
    const report = { front: meta.src, meta, outline: [], sections: [], extras: [], missing: [], manual: Object.keys(opts.manualSections || {}).filter((k) => textToBlocks(opts.manualSections[k]).length && !(A.map.parts[k] && A.map.parts[k].length)), log: map.log, tables: 0, figures: 0, equations: 0, references: 0, headings: 0, paragraphs: 0, title: "" };
    report.title = meta.title;

    const parts = [];
    let first = true;
    const sections = profile.sections.filter((s) => s.kind !== "abstract");
    const refsIdx = sections.findIndex((s) => s.kind === "references");
    // bagian wajib template yang tidak ada di naskah: diisi teks contoh (sesuai penulis contoh di halaman depan kerangka)
    const placeholderFor = {
      contrib: (() => {
        const ROLES = ["Conceptualization, Methodology, Formal analysis, Writing – original draft", "Data curation, Investigation, Visualization, Writing – review & editing", "Supervision, Validation, Writing – review & editing", "Resources, Investigation, Writing – review & editing"];
        const names = meta.authors.map((a) => a.name);
        if (names.length === 1) return `${names[0]}: Conceptualization, Methodology, Investigation, Formal analysis, Writing – original draft, Writing – review & editing.`;
        return names.map((n, i) => `${n}: ${ROLES[Math.min(i, ROLES.length - 1)]}.`).join(" ") + " All authors have read and approved the final version of the manuscript.";
      })(),
      ai: "During the preparation of this manuscript, the authors used generative AI tools solely to improve language clarity and grammar. No AI tools were used to generate data, analyses, or conclusions. The authors reviewed and edited all content and take full responsibility for the content of the publication.",
    };
    // tahap 1: tiap bagian -> item (belum XML), supaya daftar pustaka, tabel & gambar sudah dikenal sebelum tautan dibuat
    const planned = [];
    const plan = (sec, title, blocksOf) => {
      if ((!blocksOf || !blocksOf.length) && sec && sec.optional) return; // "AKNOWLEDGMENT (IF ANY)": tidak ditulis bila naskah tidak punya
      if (!blocksOf || !blocksOf.length) { planned.push({ sec, title, items: null }); return; }
      // anak judul bagian ("Methods: Analytical Approach …") tidak dipakai bila bagian langsung dibuka sub-heading lain
      if (blocksOf[0] && blocksOf[0].subtitle && blocksOf[1] && blocksOf[1].kind === "p" && /^h[1-6]$/.test(blocksOf[1].tag)) blocksOf = blocksOf.slice(1);
      const synth = new Set(blocksOf.filter((b) => b.synthetic).map((b) => normHead(blockText(b))));
      let items = E.classify(blocksOf.filter((b) => b.kind !== "figure" || !(sec && sec.kind === "references")), sec || {}, profile);
      if (!(sec && sec.kind === "references")) items = E.prepareItems(items, profile);
      planned.push({ sec, title, items, synth });
    };
    sections.forEach((sec, i) => {
      if (i === refsIdx) map.extras.forEach((x) => plan(null, x.title, x.blocks)); // bagian tambahan sebelum REFERENCES
      plan(sec, sec.title, map.parts[sec.key]);
    });
    if (refsIdx < 0) map.extras.forEach((x) => plan(null, x.title, x.blocks));
    // sub-heading bernomor ("2.1 Research Design") mengikuti nomor judul bagian
    if (jinfo.numberSubheads) planned.forEach((p) => { const m = /^(\d+)\.\s/.exec(p.title); if (m && p.items) numberSubheads(p.items, m[1], p.synth); });
    // bookmark daftar pustaka/tabel/gambar + tautan sitasi
    if (jinfo.linkCitations !== false) ctx.cite = buildCiteIndex(planned);
    // gaya IEEE (profil citeStyle "ieee", mis. COMIT): sitasi & daftar pustaka APA dikonversi ke IEEE bernomor
    report.ieee = ctx.cite && profile.references && profile.references.citeStyle === "ieee" ? toIeee(planned, ctx.cite) : null;
    ctx.jinfo = jinfo;

    // tahap 2: XML
    planned.forEach(({ sec, title, items }) => {
      if (!first && jinfo.blankBeforeSection !== false) parts.push(blankXml(profile));
      first = false;
      parts.push(sectionHeadingXml(title, sec, profile));
      if (!items) {
        parts.push(placeholderXml(placeholderFor[sec && sec.key] || `Content of the ${title.toLowerCase()} section.`, profile));
        if (sec && sec.key) report.missing.push(title);
        report.outline.push({ title, items: 0, kind: "placeholder" });
        return;
      }
      items.forEach((it) => {
        if (it.type === "table") report.tables++;
        else if (it.type === "figure") report.figures++;
        else if (it.type === "equation") report.equations++;
        else if (it.type === "ref") report.references++;
        else if (it.type === "heading") report.headings++;
        else if (it.type !== "skip") report.paragraphs++;
      });
      parts.push(itemsXml(items, profile, ctx));
      const n = items.filter((i) => i.type !== "skip").length;
      if (sec && sec.key) report.sections.push({ key: sec.key, title, items: n });
      else report.extras.push({ title, items: n });
      report.outline.push({ title, items: n, kind: sec && sec.key ? "section" : "extra" });
    });
    if (ctx.cite) {
      const C = ctx.cite;
      report.citations = { links: C.links, references: C.refs.length, cited: C.cited.size,
        uncited: C.refs.filter((r) => !C.cited.has(r.bm)).map((r) => r.names[0][0] + " (" + r.year + ")"),
        unmatched: [...new Set(C.unmatched)].filter((u) => /\p{Lu}/u.test(u)).slice(0, 30) };
    }

    // --- sisipkan ke kerangka
    let doc = await out.file("word/document.xml").async("string");
    const mk = /<w:p\b(?:(?!<w:p\b)[\s\S])*?\{\{BODY\}\}[\s\S]*?<\/w:p>/.exec(doc);
    if (!mk) throw new Error("Kerangka template tidak memiliki penanda isi {{BODY}}.");
    doc = doc.slice(0, mk.index) + parts.join("") + doc.slice(mk.index + mk[0].length);
    doc = fillFront(doc, meta, (profile.journal && profile.journal.name) || "", Object.assign({ front: "jepsi" }, jinfo), ctx);
    // namespace yang dipakai XML salinan (gambar/rumus) tapi belum ada di kerangka
    const srcRoot = /<w:document\b[^>]*>/.exec(src.docXml);
    const dstRoot = /<w:document\b[^>]*>/.exec(doc);
    if (srcRoot && dstRoot) {
      const have = new Set((dstRoot[0].match(/xmlns:[\w]+/g) || []));
      const add = (srcRoot[0].match(/xmlns:[\w]+="[^"]*"/g) || []).filter((d) => !have.has(d.split("=")[0]));
      if (add.length) doc = doc.replace(dstRoot[0], dstRoot[0].replace(/>$/, " " + add.join(" ") + ">"));
    }
    out.file("word/document.xml", doc);
    // header berjalan (JE3S): "Penulis & Penulis | Nama Jurnal, tahun, vol(no): halaman"
    for (const n of Object.keys(out.files).filter((f) => /^word\/(header|footer)\d*\.xml$/.test(f))) {
      let h = await out.file(n).async("string");
      const e = meta.editorial;
      // "Vol. {{VOL}} No. {{NO}} ({{YEAR}})" di header: data terbitan
      if (/\{\{(VOL|NO|YEAR)\}\}/.test(h)) {
        h = h.replace(/\{\{VOL\}\}/g, esc(unpad(e.volume))).replace(/\{\{NO\}\}/g, esc(unpad(e.number))).replace(/\{\{YEAR\}\}/g, esc(e.year));
        out.file(n, h);
      }
      if (h.includes("{{RUNAUTH}}") || h.includes("{{RUNTITLE}}")) {
        h = replaceToken(h, "RUNAUTH", [[{ text: runAuthors(meta) }]]);
        h = replaceToken(h, "RUNTITLE", [[{ text: runTitle(meta) }]]);
        out.file(n, h);
      }
      if (!h.includes("{{RUNHEAD}}")) continue;
      h = replaceToken(h, "RUNHEAD", [[{ text: `${runAuthors(meta)} | ${(profile.journal && profile.journal.name) || ""}, ${e.year}, ${unpad(e.volume)}(${unpad(e.number)}): ${e.pages}` }]]);
      out.file(n, h);
    }
    // relasi: hyperlink & media
    let rels = await out.file("word/_rels/document.xml.rels").async("string");
    rels = rels.replace(/\{\{DOIURL\}\}/g, escAttr(meta.editorial.doi));
    let ct = await out.file("[Content_Types].xml").async("string");
    const relXml = [];
    ctx.links.forEach((l) => relXml.push(`<Relationship Id="${l.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${escAttr(l.url)}" TargetMode="External"/>`));
    let mi = 0;
    for (const m of ctx.media) {
      if (m.external) { relXml.push(`<Relationship Id="${m.id}" Type="${escAttr(m.type)}" Target="${escAttr(m.external)}" TargetMode="External"/>`); continue; }
      const f = srcZip.file(m.path.replace(/\/\.\.\//g, "/"));
      if (!f) continue;
      const ext = (m.path.split(".").pop() || "png").toLowerCase();
      const name = `media/tp_${++mi}.${ext}`;
      out.file("word/" + name, await f.async("uint8array"));
      relXml.push(`<Relationship Id="${m.id}" Type="${escAttr(m.type)}" Target="${name}"/>`);
      if (!new RegExp(`Extension="${ext}"`, "i").test(ct)) {
        const mime = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", bmp: "image/bmp", tif: "image/tiff", tiff: "image/tiff", emf: "image/x-emf", wmf: "image/x-wmf", svg: "image/svg+xml" }[ext] || "application/octet-stream";
        ct = ct.replace("<Default ", `<Default Extension="${ext}" ContentType="${mime}"/><Default `);
      }
    }
    if (relXml.length) rels = rels.replace("</Relationships>", relXml.join("") + "</Relationships>");
    out.file("word/_rels/document.xml.rels", rels);
    out.file("[Content_Types].xml", ct);
    // entri folder di ZIP membuat file gagal dibuka/disunting lewat OneDrive/SharePoint
    Object.keys(out.files).forEach((k) => { if (out.files[k].dir) delete out.files[k]; });
    return { zip: out, report };
  }

  return { SKELETONS, JOURNAL_INFO, DUMMY, DUMMIES, analyze, fromFlatOpc, resolveMeta, textToBlocks, generate, readSource, extractBlocks, mapSections, headingKey, parseXml, _internal: { tableXml, itemsXml, paraXml, citeSpans, buildCiteIndex, linkRuns, parseRef } };
});
