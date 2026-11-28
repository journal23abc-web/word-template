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
  const SKELETONS = { jepsi: "templates/jepsi.docx" };
  /** info redaksi per jurnal (awalan DOI) */
  const JOURNAL_INFO = { jepsi: { doiPrefix: "10.66314/jepsi" } };

  /** data contoh: dipakai hanya untuk isian yang tidak ada di naskah dan tidak diisi manual */
  const DUMMY = {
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

  function runFmt(rpr) {
    const f = { b: false, i: false, sup: false, sub: false, caps: false };
    if (!rpr) return f;
    f.b = onOff(kid(rpr, "w:b"));
    f.i = onOff(kid(rpr, "w:i"));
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
      const f = runFmt(kid(r, "w:rPr"));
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
    if (/^title$/i.test(sinfo.name)) tag = "title";
    else if (outline != null && outline <= 5) tag = "h" + (outline + 1);
    else { const hm = /^heading\s*(\d)$/i.exec(sinfo.name); if (hm) tag = "h" + hm[1]; }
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
    ["ai", /^(ai disclosure|declaration of (generative )?ai|use of (generative )?ai)\b/],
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
    const color = o.link ? "0563C1" : String(o.color || profile.color || "#000000").replace("#", "");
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
    constructor(profile, src, out) { this.profile = profile; this.src = src; this.out = out; this.links = []; this.media = []; this.docPr = 900000; this.rid = 0; }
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
    let x = "";
    for (const r of runs) {
      if (!r.text) continue;
      const t = r.text.replace(/\t/g, " ");
      const rx = `<w:r>${rPrXml(profile, { b: r.b, i: r.i, sup: r.sup, sub: r.sub, link: !!r.link, size, hl: extra.hl })}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
      if (r.link && ctx && /^https?:\/\//i.test(r.link)) x += `<w:hyperlink r:id="${ctx.linkRel(r.link)}" w:history="1">${rx}</w:hyperlink>`;
      else x += rx;
    }
    return x;
  }

  function paraXml(it, profile, ctx) {
    const E = ENG();
    const f = E.paraFormat(it, profile);
    const runs = E.finalRuns(it, profile);
    const keepNext = it.type === "heading" || it.type === "section" || it.type === "caption";
    return `<w:p>${pPrXml(f, { keepNext, rpr: rPrXml(profile, { size: f.size, b: f.bold }) })}${runsXml(runs, profile, f.size, ctx)}</w:p>`;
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
      const f = { before: +T.cellBefore || 0, after: +T.cellAfter || 0, line: 1, align, leftIndent: 0, firstIndent: 0 };
      const borders = `<w:tcBorders>${r === 0 ? B(true) : ""}${r === hRows - 1 ? '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/>' : r === n - 1 ? '<w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/>' : ""}</w:tcBorders>`;
      const paras = (c.paras && c.paras.length ? c.paras : [[]]).map((runs) => {
        const rr = (runs || []).map((x) => Object.assign({}, x, { b: header ? !!T.headerBold || !!x.b : !!x.b }));
        return `<w:p>${pPrXml(f, { rpr: rPrXml(profile, { size, b: header && T.headerBold }) })}${runsXml(rr, profile, size, ctx)}</w:p>`;
      }).join("");
      const c0 = colStart(rich[r], ci), wTw = cols.slice(c0, c0 + (c.span || 1)).reduce((a, b) => a + b, 0);
      return `<w:tc><w:tcPr><w:tcW w:w="${wTw}" w:type="dxa"/>${c.span > 1 ? `<w:gridSpan w:val="${c.span}"/>` : ""}${c.vMerge ? (c.vMerge === "restart" ? '<w:vMerge w:val="restart"/>' : "<w:vMerge/>") : ""}${borders}</w:tcPr>${paras}</w:tc>`;
    };
    // lebar kolom gaya "autofit" Word: minimum = kata terpanjang (kata tidak terpotong), lebar ideal = isi sel terpanjang dalam satu baris;
    // ruang dibagi menurut selisih ideal−minimum, total = lebar area teks
    const W = (ctx && ctx.textWidthTw) || 9026;
    const chTw = Math.round((T.size || 10) * 11); // perkiraan lebar 1 huruf (twip)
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
        const ll = Math.max(0, ...lines.map((x) => x.length));
        if (sp === 1) {
          mins[c0] = Math.max(mins[c0], Math.min(W / 3, lw * chTw + 240));
          pref[c0] = Math.max(pref[c0], ll * chTw + 240);
        }
        c0 += sp;
      });
    });
    for (let k = 0; k < maxW; k++) pref[k] = Math.max(pref[k], mins[k]);
    const sumMin = mins.reduce((a, b) => a + b, 0), sumPref = pref.reduce((a, b) => a + b, 0);
    let cols;
    if (sumPref <= W) cols = pref.map((p) => (p * W) / sumPref);
    else if (sumMin >= W) cols = mins.map((m) => (m * W) / sumMin);
    else { const d = sumPref - sumMin; cols = mins.map((m, k) => m + ((W - sumMin) * (pref[k] - m)) / d); }
    cols = cols.map((c) => Math.round(c));
    const grid = cols.map((c) => `<w:gridCol w:w="${c}"/>`).join("");
    const colStart = (row, ci) => row.slice(0, ci).reduce((a, c) => a + (c.span || 1), 0);
    const rowsXml = rich.map((row, r) => `<w:tr>${r < hRows && T.repeatHeader !== false ? "<w:trPr><w:tblHeader/></w:trPr>" : ""}${row.map((c, ci) => cellXml(c, r, ci)).join("")}</w:tr>`).join("");
    const jc = T.align === "Left" ? "left" : "center";
    return `<w:tbl><w:tblPr><w:tblW w:w="${W}" w:type="dxa"/><w:jc w:val="${jc}"/><w:tblBorders><w:top w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:left w:val="nil"/><w:bottom w:val="single" w:sz="4" w:space="0" w:color="000000"/><w:right w:val="nil"/><w:insideH w:val="nil"/><w:insideV w:val="nil"/></w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="108" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="1" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr><w:tblGrid>${grid}</w:tblGrid>${rowsXml}</w:tbl>`;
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

  function equationXml(it, profile) {
    const M = MATH(), E = ENG();
    const p = E.prepareEquation ? E.prepareEquation(it, profile) : it;
    if (M && p.eq && (p.eq.omml || p.eq.ast)) {
      try { return M.buildEquationParagraph({ omml: p.eq.omml, ast: p.eq.ast }, E.equationOptions(profile, { number: p.eq.number })); } catch (e) { /* teks */ }
    }
    return paraXml(Object.assign({}, it, { type: "body" }), profile);
  }

  /** item satu bagian -> OOXML, dengan baris kosong sesuai template */
  function itemsXml(items, profile, ctx) {
    const L = (profile.layout && profile.layout.blankLines) || {};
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
          emit(equationXml(it, profile));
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
    if (f.sup) els.push(["w:vertAlign", '<w:vertAlign w:val="superscript"/>']);
    else if (f.sub) els.push(["w:vertAlign", '<w:vertAlign w:val="subscript"/>']);
    const ord = (n) => { const k = RPR_ORDER.indexOf(n); return k < 0 ? 999 : k; };
    els.sort((a, b) => ord(a[0]) - ord(b[0]));
    return els.length ? `<w:rPr>${els.map((e) => e[1]).join("")}</w:rPr>` : "";
  }
  const runX = (inner, text, f) => (text ? `<w:r>${rprWith(inner, f || {})}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>` : "");

  /** ganti penanda di kerangka. fill(token) → null (biarkan) | [paragraf] di mana tiap paragraf = [runs {text,b,i,sup,sub}] */
  function replaceToken(doc, token, paras) {
    const tk = `{{${token}}}`;
    const at = doc.indexOf(tk);
    if (at < 0) return doc;
    const pStart = Math.max(doc.lastIndexOf("<w:p>", at), doc.lastIndexOf("<w:p ", at));
    const pEnd = doc.indexOf("</w:p>", at) + 6;
    const para = doc.slice(pStart, pEnd);
    const rr = new RegExp(`<w:r\\b[^>]*>(?:(?!<w:r\\b)[\\s\\S])*?\\{\\{${token}\\}\\}[\\s\\S]*?</w:r>`).exec(para);
    if (!rr) return doc;
    const rpr = (/<w:rPr>([\s\S]*?)<\/w:rPr>/.exec(rr[0]) || [])[1] || "";
    const out = paras.map((runs) => para.slice(0, rr.index) + runs.map((r) => runX(rpr, r.text, r)).join("") + para.slice(rr.index + rr[0].length)).join("");
    return doc.slice(0, pStart) + out + doc.slice(pEnd);
  }

  /** lengkapi meta: isian kosong → data contoh. src[field] = "naskah" | "manual" | "contoh" */
  function resolveMeta(meta, opts) {
    const M = META();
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
    if (!r.editorial.doi) r.editorial.doi = `https://doi.org/${jinfo.doiPrefix || "10.00000/journal"}.v${r.editorial.volume}i${r.editorial.number}.0000`;
    else if (!/^https?:/i.test(r.editorial.doi)) r.editorial.doi = "https://doi.org/" + r.editorial.doi.replace(/^doi:\s*/i, "");
    r.src = src;
    r.citeAuthors = M ? M.apaAuthors(r.authors.map((a) => a.name)) : r.authors.map((a) => a.name).join(", ");
    r.citeTitle = M ? M.sentenceCase(r.title) : r.title;
    return r;
  }

  function fillFront(doc, m, journalName) {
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
    doc = replaceToken(doc, "KW", m.keywords.map((k, i) => [{ text: k + (i < m.keywords.length - 1 ? ";" : ".") }]));
    doc = replaceToken(doc, "ABSTRACT", m.abstract.map((p) => p.map((x) => ({ text: x.text, b: !!x.b, i: !!x.i, sup: x.sup, sub: x.sub }))));
    doc = replaceToken(doc, "RECEIVED", [[{ text: m.history.received }]]);
    doc = replaceToken(doc, "REVISED", [[{ text: m.history.revised }]]);
    doc = replaceToken(doc, "ACCEPTED", [[{ text: m.history.accepted }]]);
    const e = m.editorial;
    const t = m.citeTitle.replace(/\s+$/, "");
    doc = replaceToken(doc, "CITE", [[
      { text: `${m.citeAuthors} (${e.year}). ${t}${/[.?!]$/.test(t) ? "" : "."} ` },
      { text: journalName, i: true },
      { text: `, ${e.volume}(${e.number}), ${e.pages}. ${e.doi}` },
    ]]);
    return doc;
  }

  /** info terbitan dari header kerangka: "Vol. 2 No. 2 (2026)" */
  async function headerInfo(zip) {
    const names = Object.keys(zip.files).filter((n) => /^word\/header\d*\.xml$/.test(n));
    for (const n of names) {
      const t = (await zip.file(n).async("string")).replace(/<[^>]+>/g, "");
      const m = /Vol\.?\s*(\d+)\s*,?\s*No\.?\s*(\d+)\s*\(?\s*(\d{4})?/i.exec(t);
      if (m) return { volume: m[1], number: m[2], year: m[3] || "" };
    }
    return {};
  }

  /**
   * Periksa naskah sebelum dibuat: data halaman depan + bagian template yang ada/tidak ada.
   * opts: { source, profile, JSZip } → { meta, sections:[{key,title,found,blocks}], extras, log, analysis }
   */
  async function analyze(opts) {
    const JSZip = opts.JSZip || (typeof self !== "undefined" && self.JSZip) || (typeof require === "function" ? require("jszip") : null);
    const srcZip = opts.source instanceof JSZip ? opts.source : await JSZip.loadAsync(opts.source);
    const src = await readSource(srcZip);
    const blocks = extractBlocks(src);
    const map = mapSections(blocks, opts.profile);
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
    const metaIn = opts.meta || META().extractMeta(map);
    const meta = resolveMeta(metaIn, { editorial: opts.editorial, headerInfo: await headerInfo(out), journalInfo: JOURNAL_INFO[opts.base] || opts.journalInfo });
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
    const emitSection = (sec, title, blocksOf) => {
      if (!first) parts.push(blankXml(profile));
      first = false;
      parts.push(sectionHeadingXml(title, sec, profile));
      if (!blocksOf || !blocksOf.length) {
        parts.push(placeholderXml(placeholderFor[sec && sec.key] || `Content of the ${title.toLowerCase()} section.`, profile));
        if (sec && sec.key) report.missing.push(title);
        report.outline.push({ title, items: 0, kind: "placeholder" });
        return;
      }
      // anak judul bagian ("Methods: Analytical Approach …") tidak dipakai bila bagian langsung dibuka sub-heading lain
      if (blocksOf[0] && blocksOf[0].subtitle && blocksOf[1] && blocksOf[1].kind === "p" && /^h[1-6]$/.test(blocksOf[1].tag)) blocksOf = blocksOf.slice(1);
      let items = E.classify(blocksOf.filter((b) => b.kind !== "figure" || !(sec && sec.kind === "references")), sec || {}, profile);
      if (!(sec && sec.kind === "references")) items = E.prepareItems(items, profile);
      items.forEach((it) => {
        if (it.type === "table") report.tables++;
        else if (it.type === "figure") report.figures++;
        else if (it.type === "equation") report.equations++;
        else if (it.type === "ref") report.references++;
        else if (it.type === "heading") report.headings++;
        else if (it.type !== "skip") report.paragraphs++;
      });
      parts.push(itemsXml(items, profile, ctx));
      if (sec && sec.key) report.sections.push({ key: sec.key, title, items: items.filter((i) => i.type !== "skip").length });
      else report.extras.push({ title, items: items.filter((i) => i.type !== "skip").length });
      report.outline.push({ title, items: items.filter((i) => i.type !== "skip").length, kind: sec && sec.key ? "section" : "extra" });
    };
    sections.forEach((sec, i) => {
      if (i === refsIdx) map.extras.forEach((x) => emitSection(null, x.title, x.blocks)); // bagian tambahan sebelum REFERENCES
      emitSection(sec, sec.title, map.parts[sec.key]);
    });
    if (refsIdx < 0) map.extras.forEach((x) => emitSection(null, x.title, x.blocks));

    // --- sisipkan ke kerangka
    let doc = await out.file("word/document.xml").async("string");
    const mk = /<w:p\b(?:(?!<w:p\b)[\s\S])*?\{\{BODY\}\}[\s\S]*?<\/w:p>/.exec(doc);
    if (!mk) throw new Error("Kerangka template tidak memiliki penanda isi {{BODY}}.");
    doc = doc.slice(0, mk.index) + parts.join("") + doc.slice(mk.index + mk[0].length);
    doc = fillFront(doc, meta, (profile.journal && profile.journal.name) || "");
    // namespace yang dipakai XML salinan (gambar/rumus) tapi belum ada di kerangka
    const srcRoot = /<w:document\b[^>]*>/.exec(src.docXml);
    const dstRoot = /<w:document\b[^>]*>/.exec(doc);
    if (srcRoot && dstRoot) {
      const have = new Set((dstRoot[0].match(/xmlns:[\w]+/g) || []));
      const add = (srcRoot[0].match(/xmlns:[\w]+="[^"]*"/g) || []).filter((d) => !have.has(d.split("=")[0]));
      if (add.length) doc = doc.replace(dstRoot[0], dstRoot[0].replace(/>$/, " " + add.join(" ") + ">"));
    }
    out.file("word/document.xml", doc);
    // relasi: hyperlink & media
    let rels = await out.file("word/_rels/document.xml.rels").async("string");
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

  return { SKELETONS, JOURNAL_INFO, DUMMY, analyze, fromFlatOpc, resolveMeta, textToBlocks, generate, readSource, extractBlocks, mapSections, headingKey, parseXml, _internal: { tableXml, itemsXml, paraXml } };
});
