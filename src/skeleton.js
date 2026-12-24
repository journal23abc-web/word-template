/*
 * TplSkeleton — membuat kerangka template Templating dari SATU naskah copyedit jurnal (file .docx).
 * Dipakai untuk jurnal yang tata letaknya sama dengan template yang sudah ada (mis. keluarga JEPSI)
 * tetapi berbeda header/footer, logo, nama jurnal, DOI, atau judul bagian.
 *
 *  build({ sample, layout: "jepsi" | "ijober", JSZip }) →
 *    { zip, info: { journalName, abbrev, doiPrefix, issue, sections: [{ title, key }], layout, warnings: [] } }
 *
 * Halaman depan diganti penanda {{TITLE}}, {{AUTHORS}}, {{AFF}}, {{EMAIL}}, {{KW}}/{{KWLINE}}, {{ABSTRACT}},
 * {{RECEIVED}}, {{REVISED}}, {{ACCEPTED}}, {{CITE}}; isi artikel diganti {{BODY}}. Data penulis contoh dibuang
 * (catatan kaki, komentar, properti file, ekstensi web pihak ketiga), font tersemat dibuang supaya ringan.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.TplSkeleton = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";
  const DG = () => (typeof TplDocgen !== "undefined" ? TplDocgen : (typeof self !== "undefined" && self.TplDocgen) || (typeof require === "function" ? require("./docgen.js") : null));

  const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const ZW = /[\u200b-\u200d\ufeff]/g;
  const EMAIL = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;

  function kids(n, name) { return n && n.children ? n.children.filter((c) => c.name && (!name || c.name === name)) : []; }
  function kid(n, name) { return n && n.children ? n.children.find((c) => c.name === name) : null; }
  function* walk(n) { if (!n || !n.children) return; for (const c of n.children) { if (c.name) { yield c; yield* walk(c); } } }
  const textOf = (n) => (n.text != null ? n.text : (n.children || []).map(textOf).join(""));
  const raw = (src, n) => src.slice(n.s, n.e);

  /** paragraf: teks, run bertulisan (dengan rPr mentah) */
  function pInfo(src, p) {
    const runs = [];
    for (const r of walk(p)) {
      if (r.name !== "w:r") continue;
      const t = [...walk(r)].filter((x) => x.name === "w:t").map(textOf).join("");
      if (!t) continue;
      const rp = kid(r, "w:rPr");
      const rpr = rp ? raw(src, rp) : "";
      runs.push({ text: t, rpr, sup: /<w:vertAlign w:val="superscript"/.test(rpr), b: /<w:b\/>|<w:b w:val="(1|true|on)"\/>/.test(rpr), i: /<w:i\/>|<w:i w:val="(1|true|on)"\/>/.test(rpr) });
    }
    const ppr = kid(p, "w:pPr");
    const style = ppr && kid(ppr, "w:pStyle") ? kid(ppr, "w:pStyle").attrs["w:val"] : "";
    return { node: p, text: runs.map((r) => r.text).join("").replace(ZW, "").trim(), runs, pPr: ppr ? raw(src, ppr) : "", style, jc: ppr && kid(ppr, "w:jc") ? kid(ppr, "w:jc").attrs["w:val"] : "" };
  }
  const run = (text, rpr) => (text === "\n" ? `<w:r>${rpr || ""}<w:br/></w:r>` : `<w:r>${rpr || ""}<w:t xml:space="preserve">${esc(text)}</w:t></w:r>`);
  const para = (pi, parts) => `<w:p>${pi.pPr}${parts.map(([t, rpr]) => run(t, rpr)).join("")}</w:p>`;
  /** catatan petunjuk di template penulis: "(Cambria 9)", "(CAMBRIA 14, Capitalize Each Word, BOLD, CENTER)", "(Justify, Cambria 11)" */
  const isNote = (t) => /^\(.*\)\.?$/.test(t.trim()) && /\b(cambria|times|arial|calibri|garamond|book antiqua|font|pt|bold|italic|cent(er|re)|justif\w*|capitali[sz]e|min\.|max\.|words?|alphabetic|keywords?|size|spasi|spacing)\b/i.test(t);
  const rprOf = (pi, pred) => { const r = pi.runs.find((x) => x.text.trim() && pred(x)); return r ? r.rpr : (pi.runs[0] ? pi.runs[0].rpr : ""); };
  const noBold = (rpr) => rpr.replace(/<w:bCs?(?: w:val="[^"]*")?\/>/g, "");
  const withItalic = (rpr) => (/<w:i\/>/.test(rpr) ? rpr : rpr.replace(/(<w:rPr>(?:<w:rStyle[^>]*\/>)?(?:<w:rFonts[^>]*\/>)?(?:<w:bCs?(?: w:val="[^"]*")?\/>)*)/, "$1<w:i/>").replace(/^$/, "<w:rPr><w:i/></w:rPr>"));

  const isSectionTitle = (pi, layout) => {
    const t = pi.text;
    if (!t || t.length > 90) return false;
    if (layout === "ijober") return /^Heading1$/i.test(pi.style) || /^\d+\.\s+[A-Z][A-Z ,&-]+$/.test(t) || /^REFERENCES?$/.test(t);
    // AIEDS: judul bagian KAPITAL di tengah; tebalnya dari gaya Normal (tidak tertulis di run)
    if (layout === "aieds") { const L = t.replace(/[^\p{L}]/gu, ""); return L.length >= 4 && L === L.toUpperCase() && pi.jc === "center"; }
    const letters = t.replace(/[^\p{L}]/gu, "");
    const vis = pi.runs.filter((r) => r.text.trim());
    return letters.length >= 4 && letters === letters.toUpperCase() && vis.length > 0 && vis.every((r) => r.b);
  };

  /** pola tanggal di contoh: "August, 04 2026" → "M, DD YYYY"; "August 4, 2026" → "M D, YYYY"; "30.06.2026" → "DD.MM.YYYY" */
  function dateFormatOf(t) {
    if (/^[A-Za-z]+,\s*\d{1,2}\s+\d{4}$/.test(t)) return /,\s*0\d/.test(t) ? "M, DD YYYY" : "M, D YYYY";
    if (/^[A-Za-z]+\s+\d{1,2},\s*\d{4}$/.test(t)) return /\s0\d,/.test(t) ? "M DD, YYYY" : "M D, YYYY";
    if (/^\d{1,2}\.\d{1,2}\.\d{4}$/.test(t)) return "DD.MM.YYYY";
    if (/^\d{1,2}\s+[A-Za-z]+\s+\d{4}$/.test(t)) return "D M YYYY";
    if (/^\d{1,2}-\d{1,2}-\d{4}$/.test(t)) return "DD-MM-YYYY";
    return "";
  }

  async function build(opts) {
    const JSZip = opts.JSZip || (typeof self !== "undefined" && self.JSZip) || (typeof require === "function" ? require("jszip") : null);
    const layout = ["ijober", "je3s", "aieds"].includes(opts.layout) ? opts.layout : "jepsi";
    const D = DG();
    const zin = opts.sample instanceof JSZip ? opts.sample : await JSZip.loadAsync(opts.sample);
    const docFile = zin.file("word/document.xml");
    if (!docFile) throw new Error("File contoh bukan dokumen Word (.docx) yang valid.");
    let src = await docFile.async("string");
    const root = D.parseXml(src);
    const body = [...walk(root)].find((n) => n.name === "w:body");
    if (!body) throw new Error("Isi dokumen contoh tidak terbaca.");
    const top = kids(body);
    const warnings = [];

    // ---------- 1) awal isi artikel & daftar judul bagian ----------
    const startIdx = top.findIndex((n) => n.name === "w:p" && /^(\d+\.\s*)?INTRODUCTION$/i.test(pInfo(src, n).text));
    if (startIdx < 0) throw new Error("Judul INTRODUCTION tidak ditemukan di file contoh. Pastikan file ini naskah copyedit jurnal tersebut.");
    const sectPr = top[top.length - 1] && top[top.length - 1].name === "w:sectPr" ? top[top.length - 1] : null;
    const sections = [], replaceNodeLater = [];
    top.slice(startIdx).forEach((n) => {
      if (n.name !== "w:p") return;
      const pi = pInfo(src, n);
      if (!isSectionTitle(pi, layout)) return;
      // "AKNOWLEDGMENT (IF ANY)" -> judul "AKNOWLEDGMENT", bagian opsional (tidak diberi isi contoh bila naskah tidak punya)
      const optional = /\((if any|if applicable|optional|jika ada|bila ada|opsional)\)/i.test(pi.text);
      const title = pi.text.replace(/\s*\([^)]*\)\s*$/, "").trim() || pi.text;
      const hk = D.headingKey(title);
      sections.push(Object.assign({ title, key: hk.key }, optional ? { optional: true } : {}));
      if (title !== pi.text) replaceNodeLater.push({ n, pi, title });
    });

    // ---------- 2) halaman depan → penanda ----------
    const edits = []; // {s, e, x}
    const replaceNode = (n, x) => edits.push({ s: n.s, e: n.e, x });
    const front = top.slice(0, startIdx);
    const fps = front.filter((n) => n.name === "w:p").map((n) => pInfo(src, n));
    const info = { layout, journalName: "", abbrev: "", doiPrefix: "", issue: "", sections, warnings };

    let titleP;
    if (layout === "je3s") {
      // paragraf judul berisi kotak teks kop jurnal (nama jurnal, Vol/No/pp, ISSN, DOI) + teks judul:
      // run judul (anak langsung tanpa gambar) diganti {{TITLE}}; baris Vol/pp & DOI di kotak teks diberi penanda
      const hasDraw = (r) => [...walk(r)].some((x) => /^(w:drawing|w:pict|mc:AlternateContent)$/.test(x.name));
      titleP = fps.find((p) => kids(p.node, "w:r").some((r) => !hasDraw(r) && textOf(r).replace(ZW, "").trim().length > 10));
      if (!titleP) throw new Error("Judul artikel di halaman depan contoh tidak ditemukan.");
      const truns = kids(titleP.node, "w:r").filter((r) => !hasDraw(r) && textOf(r).length);
      const trp = kid(truns[0], "w:rPr");
      truns.forEach((r, k) => replaceNode(r, k ? "" : run("{{TITLE}}", trp ? raw(src, trp) : "")));
      for (const n of walk(titleP.node)) {
        if (n.name !== "w:p") continue;
        const q = pInfo(src, n);
        const vm = /^Vol\.?\s*(\d+)\s*,\s*No\.?\s*(\d+)\s*,\s*([^,]+?)\s*,\s*pp\.?\s*([\d–-]+)/i.exec(q.text);
        if (vm) {
          if (!info.issue) info.issue = `Vol. ${+vm[1]} No. ${+vm[2]} (${vm[3]})`;
          replaceNode(n, para(q, [[`Vol. ${vm[1]}, No. ${vm[2]}, ${vm[3]}, pp. {{PAGES}}`, q.runs[0] ? q.runs[0].rpr : ""]]));
          continue;
        }
        const dm = /^https?:\/\/doi\.org\/(10\.\d{4,9}\/[A-Za-z0-9]+)/i.exec(q.text);
        if (dm) {
          info.doiPrefix = info.doiPrefix || dm[1];
          const hl = [...walk(n)].find((x) => x.name === "w:hyperlink");
          const rid = hl && hl.attrs["r:id"];
          if (rid) info._doiRel = rid;
          const r0 = q.runs.find((x) => /doi\.org/.test(x.text)) || q.runs[0];
          replaceNode(n, `<w:p>${q.pPr}${rid ? `<w:hyperlink r:id="${rid}" w:history="1">${run("{{DOI}}", r0.rpr)}</w:hyperlink>` : run("{{DOI}}", r0.rpr)}</w:p>`);
        }
      }
    } else {
      titleP = fps.find((p) => p.text.length > 10);
      if (!titleP) throw new Error("Judul artikel di halaman depan contoh tidak ditemukan.");
      replaceNode(titleP.node, para(titleP, [["{{TITLE}}", rprOf(titleP, () => true)]]));
    }
    // template penulis: judul contoh bisa berlanjut ke paragraf berikutnya ("Written in English") dan diikuti catatan petunjuk
    // "(CAMBRIA 14, …)" — paragraf itu dibuang, bukan dikira baris penulis
    let after = fps.slice(fps.indexOf(titleP) + 1).filter((p) => p.text);
    const tSize = (p) => (/<w:sz w:val="(\d+)"/.exec(rprOf(p, () => true)) || [])[1];
    while (after.length && (isNote(after[0].text) || (layout !== "je3s" && !after[0].runs.some((r) => r.sup) && !/,/.test(after[0].text) && after[0].runs.filter((r) => r.text.trim()).every((r) => r.b) && tSize(after[0]) === tSize(titleP)))) {
      replaceNode(after[0].node, ""); after = after.slice(1);
    }
    after = after.filter((p) => { if (isNote(p.text)) { replaceNode(p.node, ""); return false; } return true; });

    if (layout === "aieds") {
      // AIEDS / AILLCE: nama penulis (tebal) & instansinya (baris berikutnya) berpasangan; ✉ (Wingdings) di belakang penulis korespondensi;
      // tabel ABSTRACT (kiri, berlatar) | OPEN ACCESS, ARTICLE HISTORY, KEYWORDS (kanan); "Correspondence Author: ✉ e-mail"; "To cite this article"
      const tblIdx = front.findIndex((n) => n.name === "w:tbl");
      if (tblIdx < 0) throw new Error("Tabel ABSTRACT / ARTICLE HISTORY tidak ditemukan; mungkin tata letaknya bukan seperti AIEDS.");
      const ppl = front.slice(front.indexOf(titleP.node) + 1, tblIdx).filter((n) => n.name === "w:p").map((n) => pInfo(src, n)).filter((p) => p.text);
      const nameP = ppl.find((p) => p.runs.some((r) => r.b)) || ppl[0];
      const affP = ppl[ppl.indexOf(nameP) + 1];
      if (!nameP || !affP) warnings.push("Pasangan nama penulis & instansi tidak ditemukan.");
      ppl.forEach((p) => {
        if (p === nameP) replaceNode(p.node, para(p, [["{{AUTHOR}}", rprOf(p, (r) => r.b)]]));
        else if (p === affP) replaceNode(p.node, para(p, [["{{AUTHORAFF}}", rprOf(p, () => true)]]));
        else replaceNode(p.node, "");
      });
      const sym = /<w:sym w:font="([^"]+)" w:char="([0-9A-Fa-f]{4})"\/>/.exec(src.slice(front[0].s, front[tblIdx].s));
      if (sym) info.corrMark = sym[2].toUpperCase();
      // tabel depan
      let mode = null, absDone = false, kwDone = false;
      for (const n of walk(front[tblIdx])) {
        if (n.name !== "w:p") continue;
        const p = pInfo(src, n), t = p.text;
        if (!t) continue;
        if (/^ABSTRACT$/i.test(t)) { mode = "abs"; continue; }
        if (/^ARTICLE HISTORY$/i.test(t)) { mode = "hist"; continue; }
        if (/^KEYWORDS?$/i.test(t)) { mode = "kw"; continue; }
        if (/open access/i.test(t) && t.length < 20) continue;
        // satu paragraf per tanggal (AILLCE) atau satu paragraf dengan <w:br/> (AIEDS: "Received: …↵Revised: …↵Accepted: …")
        const hs = [...t.matchAll(/(Received|Revised|Accepted|Published)\s*:\s*(.*?)(?=(?:Received|Revised|Accepted|Published)\s*:|$)/gis)];
        if (hs.length && /^(Received|Revised|Accepted|Published)\s*:/i.test(t)) {
          const parts = [], rp = rprOf(p, () => true);
          hs.forEach((hm) => {
            if (!info.dateFormat) info.dateFormat = dateFormatOf(hm[2].trim());
            const lab = hm[1][0].toUpperCase() + hm[1].slice(1).toLowerCase();
            if (/^Published/i.test(lab)) return;
            if (parts.length) parts.push(["\n", rp]);
            parts.push([lab + ": ", rp], ["{{" + lab.toUpperCase() + "}}", rp]);
          });
          replaceNode(n, parts.length ? para(p, parts) : "");
          continue;
        }
        if (mode === "kw") {
          if (!kwDone) { replaceNode(n, para(p, [["{{KW}}", rprOf(p, () => true)]])); kwDone = true; } else replaceNode(n, "");
          info.kwPeriod = /\.\s*$/.test(t);
          continue;
        }
        if (mode === "abs" || t.length > 120) {
          if (!absDone) { replaceNode(n, para(p, [["{{ABSTRACT}}", rprOf(p, (r) => !r.b)]])); absDone = true; } else replaceNode(n, "");
        }
      }
      if (!absDone) warnings.push("Paragraf abstrak di contoh tidak ditemukan.");
      if (!kwDone) warnings.push("Keywords di contoh tidak ditemukan.");
      // setelah tabel: korespondensi (paragrafnya juga memuat garis pemisah — gambar dipertahankan) & To cite
      for (const n of front.slice(tblIdx + 1)) {
        if (n.name !== "w:p") continue;
        const p = pInfo(src, n), t = p.text;
        if (/^Correspond/i.test(t)) {
          let x = raw(src, n);
          const em = EMAIL.exec(x);
          if (em) {
            // run/tautan e-mail contoh -> satu run {{EMAIL}} (tautan mailto dibuat add-in)
            const hl = /<w:hyperlink\b[^>]*>(?:(?!<\/w:hyperlink>)[\s\S])*?<\/w:hyperlink>/g;
            let done = false;
            x = x.replace(hl, (h) => {
              if (done || !EMAIL.test(h.replace(/<[^>]+>/g, ""))) return h;
              done = true;
              const rp = ((/<w:rPr>[\s\S]*?<\/w:rPr>/.exec(h) || [""])[0]).replace(/<w:rStyle w:val="Hyperlink"\/>/, "");
              return run("{{EMAIL}}", rp);
            });
            if (!done) x = x.replace(/(<w:t(?:\s[^>]*)?>)[^<]*@[^<]*(<\/w:t>)/, "$1{{EMAIL}}$2");
            replaceNode(n, x);
          }
          continue;
        }
        if (/^To cite this article/i.test(t)) {
          const itRaw = p.runs.filter((r) => r.i && !/to cite/i.test(r.text)).map((r) => r.text).join("").trim().replace(/[,.\s]+$/, "");
          info.citeVolumeItalic = /,\s*(\d+|[Xx]+)\s*\(?$/.test(itRaw);
          const it = itRaw.replace(/[,\s]+(\d+|[Xx]+)\s*(\(\s*(\d+|[Xx]+)?\s*\)?)?$/, "").replace(/[,\s(]+$/, "");
          if (it) info.journalName = it;
          const doi = /doi\.org\/(10\.\d{4,9}\/[A-Za-z]+)/i.exec(t);
          if (doi) info.doiPrefix = doi[1];
          info.noDoi = !/doi\.org|\bdoi\b/i.test(t);
          const lab = rprOf(p, (r) => /to cite/i.test(r.text)), val = noBold(rprOf(p, (r) => !/to cite/i.test(r.text) && !r.i && r.text.trim().length > 1));
          replaceNode(n, para(p, [["To cite this article", lab], [": ", val], ["{{CITE}}", val]]));
        }
      }
    } else if (layout === "jepsi") {
      // penulis = baris pertama setelah judul; afiliasi = baris sampai "Corresponding …"; tabel ARTICLE INFO/ABSTRACT
      let i = 0, affDone = false;
      if (after[i] && !/correspond|e-?mail/i.test(after[i].text)) { replaceNode(after[i].node, para(after[i], [["{{AUTHORS}}", rprOf(after[i], (r) => !r.sup)]])); i++; }
      else warnings.push("Baris penulis tidak ditemukan.");
      for (; i < after.length; i++) {
        const p = after[i];
        if (/correspond|e-?mail/i.test(p.text)) {
          const label = (p.text.split(EMAIL)[0] || "Corresponding e-mail: ").replace(/\s*$/, " ");
          replaceNode(p.node, para(p, [[label, rprOf(p, (r) => !EMAIL.test(r.text))], ["{{EMAIL}}", rprOf(p, (r) => EMAIL.test(r.text))]]));
          break;
        }
        if (!affDone) { replaceNode(p.node, para(p, [["{{AFF}}", rprOf(p, (r) => !r.sup)]])); affDone = true; }
        else replaceNode(p.node, "");
      }
      const tbl = front.find((n) => n.name === "w:tbl");
      if (!tbl) throw new Error("Tabel ARTICLE INFO / ABSTRACT tidak ditemukan; mungkin tata letaknya seperti IJOBER.");
      let inKw = false, inHist = false, kwDone = false, absDone = false;
      for (const n of walk(tbl)) {
        if (n.name !== "w:p") continue;
        const p = pInfo(src, n), t = p.text;
        if (!t) continue;
        if (isNote(t)) { replaceNode(n, ""); continue; }
        if (/^Keywords?\b/i.test(t)) { inKw = true; inHist = false; const rest = t.replace(/^Keywords?\s*:?\s*/i, ""); if (rest) { info.kwPeriod = /\.\s*$/.test(rest); replaceNode(n, para(p, [[t.slice(0, t.length - rest.length), rprOf(p, (r) => r.b)], ["{{KW}}", rprOf(p, (r) => !r.b)]])); kwDone = true; } continue; }
        if (/^Article History/i.test(t)) { inHist = true; inKw = false; continue; }
        if (/^(ARTICLE INFO|ABSTRACT)$/i.test(t) || /open access/i.test(t)) { inKw = inHist = false; continue; }
        if (/^To cite this article/i.test(t)) {
          // nama jurnal = bagian miring; DOI = awalan doi
          const itRaw = p.runs.filter((r) => r.i && !/to cite/i.test(r.text)).map((r) => r.text).join("").trim().replace(/[,.\s]+$/, "");
          info.citeVolumeItalic = /,\s*(\d+|[Xx]+)\s*\(?$/.test(itRaw); // "Journal Name, 1" miring → volume ikut miring (APA 7)
          const it = itRaw.replace(/[,\s]+(\d+|[Xx]+)\s*(\(\s*(\d+|[Xx]+)?\s*\)?)?$/, "").replace(/[,\s(]+$/, "");
          if (it) info.journalName = it;
          const doi = /doi\.org\/(10\.\d{4,9}\/[A-Za-z]+)/i.exec(t);
          if (doi) info.doiPrefix = doi[1];
          info.noDoi = !/doi\.org|\bdoi\b/i.test(t); // jurnal belum ber-DOI (mis. COMIT): DOI tidak ditulis di "To cite"
          const iss = /,\s*(\d+)\((\d+)\)/.exec(t);
          if (iss) info.issue = `Vol. ${iss[1]} No. ${iss[2]}`;
          const lab = rprOf(p, (r) => r.b), val = noBold(rprOf(p, (r) => !r.b && !r.i));
          replaceNode(n, para(p, [["To cite this article", lab], [": ", val], ["{{CITE}}", val]]));
          inKw = inHist = false;
          continue;
        }
        if (t.length > 200 && !absDone) { replaceNode(n, para(p, [["{{ABSTRACT}}", rprOf(p, () => true)]])); absDone = true; inKw = inHist = false; continue; }
        if (t.length > 200) { replaceNode(n, ""); continue; }
        if (inKw) { info.kwPeriod = /\.\s*$/.test(t); if (!kwDone) { replaceNode(n, para(p, [["{{KW}}", rprOf(p, () => true)]])); kwDone = true; } else replaceNode(n, ""); continue; }
        if (inHist) {
          const m = /^(Received|Revised|Accepted|Published|Available online)\s*:/i.exec(t);
          if (m && !info.dateFormat) info.dateFormat = dateFormatOf(t.slice(m[0].length).trim().split(/(?=Revised|Accepted|Published)/i)[0].trim());
          const all = [...t.matchAll(/(Received|Revised|Accepted)\s*:/gi)];
          if (m && all.length > 1) {
            // "Received: …<br/>Revised: …<br/>Accepted: …" dalam satu paragraf (dipisah ganti baris)
            const rp = rprOf(p, () => true), parts = [];
            all.forEach((x, k) => { const lab = x[1][0].toUpperCase() + x[1].slice(1).toLowerCase(); if (k) parts.push(["\n", rp]); parts.push([lab + ": ", rp], ["{{" + lab.toUpperCase() + "}}", rp]); });
            replaceNode(n, para(p, parts));
          } else if (m) { const lab = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase(); replaceNode(n, para(p, [[lab + ": ", rprOf(p, () => true)], ["{{" + lab.toUpperCase().split(" ")[0] + "}}", rprOf(p, () => true)]])); }
        }
      }
      if (!absDone) warnings.push("Paragraf abstrak di contoh tidak ditemukan.");
      if (!kwDone) warnings.push("Keywords di contoh tidak ditemukan.");
    } else if (layout === "je3s") {
      // JE3S: penulis, afiliasi, *Corresponding Author, e-mail, Received …; Revised …; Accepted …, Abstract: …, Keywords: …, How to Cite: …
      let authorsDone = false, affDone = false;
      for (const p of after) {
        const t = p.text;
        const lab = rprOf(p, (r) => r.b), val = noBold(rprOf(p, (r) => !r.b));
        if (/^\*\s*Corresponding/i.test(t) || /^Copyright\b/i.test(t) || /licen[sc]ed under/i.test(t)) { affDone = true; continue; }
        if (/^e-?mail\s*:/i.test(t)) { replaceNode(p.node, para(p, [[(/^(e-?mail\s*:\s*)/i.exec(t) || ["", "e-mail: "])[1], rprOf(p, (r) => !EMAIL.test(r.text))], ["{{EMAIL}}", rprOf(p, (r) => EMAIL.test(r.text))]])); affDone = true; continue; }
        if (/^Received\b/i.test(t)) {
          const dm = /Received\s*:\s*([^;]+)/i.exec(t); if (dm) info.dateFormat = dateFormatOf(dm[1].trim());
          replaceNode(p.node, para(p, [["Received", lab], [": ", val], ["{{RECEIVED}}", val], ["; ", val], ["Revised", lab], [": ", val], ["{{REVISED}}", val], ["; ", val], ["Accepted", lab], [": ", val], ["{{ACCEPTED}}", val]]));
          continue;
        }
        if (/^Abstract\s*:/i.test(t)) { replaceNode(p.node, para(p, [["Abstract:", lab], [" ", val], ["{{ABSTRACT}}", val]])); continue; }
        if (/^Keywords?\s*:/i.test(t)) {
          info.keywordSep = /;/.test(t.replace(/^Keywords?\s*:/i, "")) ? "; " : ", ";
          replaceNode(p.node, para(p, [["Keywords:", lab], [" ", val], ["{{KWLINE}}", val]]));
          continue;
        }
        if (/^How to Cite\s*:/i.test(t)) {
          const itRaw = p.runs.filter((r) => r.i).map((r) => r.text).join("").trim().replace(/[,.\s]+$/, "");
          info.citeVolumeItalic = /,\s*\d+$/.test(itRaw);
          const nm = itRaw.replace(/[,\s]+\d+(\s*\(\d+\))?$/, "");
          if (nm) info.journalName = nm;
          const doi = /doi\.org\/(10\.\d{4,9}\/[A-Za-z0-9]+)/i.exec(t);
          if (doi && !info.doiPrefix) info.doiPrefix = doi[1];
          const longest = p.runs.filter((r) => !r.i && !r.b).sort((a, b) => b.text.length - a.text.length)[0];
          const plain = noBold(longest ? longest.rpr : rprOf(p, (r) => !r.b && !r.i));
          replaceNode(p.node, para(p, [["How to Cite:", lab], [" ", plain], ["{{CITE}}", plain]]));
          continue;
        }
        if (!authorsDone) { replaceNode(p.node, para(p, [["{{AUTHORS}}", rprOf(p, (r) => !r.sup)]])); authorsDone = true; continue; }
        if (!affDone) { replaceNode(p.node, para(p, [["{{AFF}}", rprOf(p, (r) => !r.sup)]])); affDone = true; continue; }
      }
      if (!authorsDone) warnings.push("Baris penulis tidak ditemukan.");
    } else {
      // IJOBER: judul, penulis, afiliasi, *e-mail, (Received …), ABSTRACT, abstrak, Keywords
      let authorsDone = false, affDone = false, pastAff = false;
      for (const p of after) {
        const t = p.text;
        if (t === "ABSTRACT") { pastAff = true; continue; }
        if (/open access|licen[cs]e|creative commons|CC BY/i.test(t)) { pastAff = true; continue; } // baris lisensi (PJER) dipertahankan
        if (/^\*?\s*e-?mail/i.test(t)) { pastAff = true; replaceNode(p.node, para(p, [["*e-mail: ", rprOf(p, (r) => !EMAIL.test(r.text))], ["{{EMAIL}}", rprOf(p, (r) => EMAIL.test(r.text))]])); continue; }
        if (/^\(Received/i.test(t)) {
          pastAff = true;
          // format dari ketiga tanggal: satu saja yang berawalan nol ("November 03, 2026") berarti hari selalu dua digit
          const ds = [...t.matchAll(/(?:Received|Revised|Accepted)\s*:\s*([^;)]+)/gi)].map((x) => dateFormatOf(x[1].trim())).filter(Boolean);
          if (ds.length) info.dateFormat = ds.includes("M DD, YYYY") ? "M DD, YYYY" : ds[0];
          const lab = rprOf(p, (r) => r.b), val = rprOf(p, (r) => !r.b);
          replaceNode(p.node, para(p, [["(", val], ["Received", lab], [": ", val], ["{{RECEIVED}}", val], ["; ", val], ["Revised", lab], [": ", val], ["{{REVISED}}", val], ["; ", val], ["Accepted", lab], [": ", val], ["{{ACCEPTED}}", val], [")", val]]));
          continue;
        }
        if (/^Keywords?\b/i.test(t)) { replaceNode(p.node, para(p, [["Keywords", rprOf(p, (r) => r.b)], [": ", rprOf(p, (r) => !r.b)], ["{{KWLINE}}", rprOf(p, (r) => !r.b)]])); continue; }
        if (t.length > 200) { replaceNode(p.node, para(p, [["{{ABSTRACT}}", rprOf(p, () => true)]])); continue; }
        if (!authorsDone) { replaceNode(p.node, para(p, [["{{AUTHORS}}", rprOf(p, (r) => !r.sup)]])); authorsDone = true; continue; }
        if (!affDone) { replaceNode(p.node, para(p, [["{{AFF}}", rprOf(p, (r) => !r.sup)]])); affDone = true; continue; }
        if (affDone && !pastAff && !/^\(|^ABSTRACT/.test(t)) replaceNode(p.node, ""); // afiliasi berikutnya: digandakan add-in
      }
    }

    // ---------- 3) isi artikel → {{BODY}} ----------
    const bodyStart = top[startIdx].s, bodyEnd = sectPr ? sectPr.s : body.e - "</w:body>".length;
    edits.push({ s: bodyStart, e: bodyEnd, x: "<w:p><w:r><w:t>{{BODY}}</w:t></w:r></w:p>" });
    edits.sort((a, b) => b.s - a.s);
    edits.forEach((ed) => { src = src.slice(0, ed.s) + ed.x + src.slice(ed.e); });
    src = src.replace(/(<w:pgNumType\b[^>]*w:start=")\d+(")/g, "$11$2");
    if (layout === "je3s") src = je3sKop(src);

    // ---------- 4) info jurnal dari header ----------
    let headerText = "";
    for (const n of Object.keys(zin.files).filter((f) => /^word\/header\d*\.xml$/.test(f))) headerText += " " + (await zin.file(n).async("string")).replace(/<[^>]+>/g, " ");
    headerText = headerText.replace(/\s+/g, " ");
    let footText = "";
    for (const n of Object.keys(zin.files).filter((f) => /^word\/footer\d*\.xml$/.test(f))) footText += " " + (await zin.file(n).async("string")).replace(/<[^>]+>/g, " ");
    const url = /index\.php\/([A-Za-z]+)/.exec(headerText) || /index\.php\/([A-Za-z]+)/.exec(footText); // PJER: alamat jurnal di footer
    info.abbrev = (url && url[1].toUpperCase()) || (info.doiPrefix.split("/")[1] || "").toUpperCase();
    if (!info.issue) { const v = /Vol(?:ume)?\.?\s*(\d+)\s*,?\s*N(?:o|omor|umber)\.?\s*(\d+)/i.exec(headerText); if (v) info.issue = `Vol. ${v[1]} No. ${v[2]}`; }
    if (!info.journalName) {
      // nama jurnal: teks header terpanjang yang bukan ISSN/URL/Vol
      const cand = headerText.split(/\s{2,}|E-ISSN|P-ISSN|ISSN|https?:\/\/\S+|Vol\.|PAGE|\d{4}-\d{3}[\dXx]|\|/).map((x) => x.trim().replace(/^[,.\s]+|[,.\s]+$/g, ""))
        .filter((x) => /[A-Za-z]{4}/.test(x) && x.split(" ").length >= 3 && !/\d/.test(x) && !/^(Page|No\.)/i.test(x));
      info.journalName = cand.sort((a, b) => b.length - a.length)[0] || info.abbrev;
    }
    if (!sections.some((s) => s.key === "refs")) warnings.push("Judul REFERENCES tidak ditemukan di contoh.");

    // ---------- 5) bersihkan paket ----------
    const out = new JSZip();
    const names = Object.keys(zin.files).filter((n) => !zin.files[n].dir);
    const used = new Set([...src.matchAll(/r:(?:id|embed|link|pict)="([^"]+)"/g)].map((m) => m[1]));
    let rels = zin.file("word/_rels/document.xml.rels") ? await zin.file("word/_rels/document.xml.rels").async("string") : "";
    if (info._doiRel) rels = rels.replace(new RegExp(`(<Relationship\\b[^>]*Id="${info._doiRel}"[^>]*Target=")[^"]*(")`), "$1{{DOIURL}}$2").replace(new RegExp(`(<Relationship\\b[^>]*Target=")[^"]*("[^>]*Id="${info._doiRel}")`), "$1{{DOIURL}}$2");
    delete info._doiRel;
    rels = rels.replace(/<Relationship\b[^>]*\/>/g, (rel) => {
      const id = (/Id="([^"]+)"/.exec(rel) || [])[1];
      if (/\/(hyperlink|image|comments|commentsExtended|commentsIds|people|commentsExtensible)"/.test(rel) && !used.has(id)) return "";
      return rel;
    });
    const usedMedia = new Set();
    for (const n of names.filter((f) => f.endsWith(".rels"))) {
      const x = n === "word/_rels/document.xml.rels" ? rels : await zin.file(n).async("string");
      for (const m of x.matchAll(/Target="(?:\.\.\/)?(?:word\/)?(media\/[^"]+)"/g)) usedMedia.add("word/" + m[1]);
    }
    const drop = (n) => /^word\/(fonts|webextensions)\//.test(n) || n === "word/_rels/fontTable.xml.rels" || /^word\/(comments|commentsExtended|commentsIds|commentsExtensible|people)\.xml$/.test(n)
      || (/^word\/media\//.test(n) && !usedMedia.has(n));
    for (const n of names) {
      if (drop(n)) continue;
      let data;
      if (n === "word/document.xml") data = src;
      else if (n === "word/_rels/document.xml.rels") data = rels;
      else if (/\.(xml|rels)$/.test(n)) {
        data = await zin.file(n).async("string");
        if (n === "word/fontTable.xml") data = data.replace(/<w:embed(?:Regular|Bold|Italic|BoldItalic)\b[^>]*\/>/g, "");
        // header "… Vol. 1 No. 1 (2026)" -> Vol. {{VOL}} No. {{NO}} ({{YEAR}}): ikut data terbitan yang diisi di panel
        if (layout !== "je3s" && /^word\/header\d*\.xml$/.test(n)) data = issueTokens(data);
        // header/footer yang dirata kanan dengan deretan spasi ("            Nama Jurnal | 7"): spasi dibuang, paragraf rata kanan,
        // supaya nomor halaman dua/tiga digit tidak terlempar ke baris berikutnya
        if (/^word\/(header|footer)\d*\.xml$/.test(n)) data = spaceAligned(data);
        if (layout === "aieds" && /^word\/header\d*\.xml$/.test(n)) {
          data = data.replace(/<w:p\b[^>]*>(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/g, (pp) => {
            if (/<w:drawing|<w:pict|<w:txbx/.test(pp)) return pp;
            const tx = pp.replace(/<[^>]+>/g, "");
            if (!/[│|]/.test(tx)) return pp;
            const rp = (/<w:r\b[^>]*>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)/.exec(pp) || [])[1] || "";
            const ppr = (/<w:pPr>[\s\S]*?<\/w:pPr>/.exec(pp) || [""])[0];
            const bar = /│/.test(tx) ? "│" : "|";
            return `<w:p>${ppr}${run("{{RUNAUTH}}", rp)}<w:r>${rp}<w:tab/><w:t>${bar}</w:t></w:r><w:r>${rp}<w:tab/></w:r>${run("{{RUNTITLE}}", rp)}</w:p>`;
          });
        }
        // header berjalan JE3S: "Penulis & Penulis | Nama Jurnal, 2026, 7(4): 179–190" -> {{RUNHEAD}}
        if (layout === "je3s" && /^word\/header\d*\.xml$/.test(n)) {
          data = data.replace(/<w:p\b[^>]*>(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/g, (pp) => {
            const tx = pp.replace(/<w:instrText[\s\S]*?<\/w:instrText>/g, "").replace(/<[^>]+>/g, "");
            if (!/\|/.test(tx) || !/\d{4}/.test(tx)) return pp;
            const rp = (/<w:r\b[^>]*>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)/.exec(pp) || [])[1] || "";
            const ppr = (/<w:pPr>[\s\S]*?<\/w:pPr>/.exec(pp) || [""])[0];
            if (!info.journalName) { const jm = /\|\s*([^,|]+?),\s*\d{4}/.exec(tx); if (jm) info.journalName = jm[1].trim(); }
            return `<w:p>${ppr}${run("{{RUNHEAD}}", rp)}</w:p>`;
          });
        }
        if (n === "word/settings.xml") data = data.replace(/<w:(?:embedTrueTypeFonts|embedSystemFonts|saveSubsetFonts)\b[^>]*\/>/g, "").replace(/<w:rsids>[\s\S]*?<\/w:rsids>/, "");
        if (n === "_rels/.rels") data = data.replace(/<Relationship\b[^>]*webextension[^>]*\/>/g, "");
        if (n === "[Content_Types].xml") data = data.replace(/<Override\b[^>]*PartName="\/word\/(?:webextensions|fonts)\/[^"]*"[^>]*\/>/g, "").replace(/<Override\b[^>]*PartName="\/word\/(?:comments|commentsExtended|commentsIds|commentsExtensible|people)\.xml"[^>]*\/>/g, "").replace(/<Default Extension="odttf"[^>]*\/>/g, "");
        if (n === "docProps/core.xml") data = data.replace(/<(dc:creator|cp:lastModifiedBy|dc:title|dc:subject|cp:keywords|dc:description)>[^<]*<\/\1>/g, "<$1></$1>");
        if (n === "docProps/app.xml") data = data.replace(/<(Company|Manager)>[^<]*<\/\1>/g, "<$1></$1>");
        // catatan kaki/akhir milik isi artikel contoh: sisakan pemisah saja
        if (n === "word/footnotes.xml" || n === "word/endnotes.xml") data = data.replace(/<w:(footnote|endnote)\b(?![^>]*w:type="(?:separator|continuationSeparator|continuationNotice)")[^>]*>[\s\S]*?<\/w:\1>/g, "");
      } else data = await zin.file(n).async("uint8array");
      out.file(n, data);
    }
    Object.keys(out.files).forEach((k) => { if (out.files[k].dir) delete out.files[k]; }); // entri folder mengganggu OneDrive/SharePoint
    return { zip: out, info };
  }

  /** tebak tata letak dari isi contoh: tabel ARTICLE INFO → JEPSI; "1. INTRODUCTION" bernomor → IJOBER */
  async function guessLayout(sample, JSZip) {
    JSZip = JSZip || (typeof self !== "undefined" && self.JSZip);
    const z = sample instanceof JSZip ? sample : await JSZip.loadAsync(sample);
    const f = z.file("word/document.xml");
    if (!f) return "";
    const t = (await f.async("string")).replace(/<\/w:p>/g, "\n").replace(/<[^>]+>/g, "");
    if (/^\s*How to Cite\s*:/mi.test(t) && /^\s*Abstract\s*:/mi.test(t)) return "je3s";
    if (/^\s*ARTICLE HISTORY\s*$/m.test(t) && /Correspond\w* Author\s*:/i.test(t) && !/^\s*ARTICLE INFO\s*$/m.test(t)) return "aieds";
    if (/^\s*ARTICLE INFO\s*$/m.test(t)) return "jepsi";
    if (/^\s*1\.\s*INTRODUCTION\s*$/m.test(t)) return "ijober";
    return "";
  }

  /** profil untuk jurnal baru: salinan profil tata letak dasar + nama jurnal + judul bagian dari contoh */
  /**
   * Kop jurnal JE3S di halaman 1 disamakan dengan template JE3S terbaru (691-REV1): kotak kop dimulai ±1,4 cm dari tepi atas
   * kertas (bukan menempel di tepi), judul artikel mulai ±4,1 cm dari tepi atas sehingga ada jarak ±1,1 cm di bawah kotak kop.
   * Naskah contoh lama menaruh kotak 2,2 cm DI ATAS paragraf judul (relatif paragraf) sehingga di Word kotak menempel ke tepi
   * kertas dan judul langsung di bawahnya.
   */
  const KOP_TOP_CM = 1.39, TITLE_TOP_CM = 4.1;
  // "Vol. 1 No. 1 (2026)" — juga template penulis "Vol. X No. X (202X)"
  const MONTHS = "January|February|March|April|May|June|July|August|September|October|November|December|Januari|Februari|Maret|Mei|Juni|Juli|Agustus|Oktober|Desember";
  const RE_ISSUE = new RegExp(`Vol(?:ume)?\\.?\\s*(?:\\d+|X+)\\s*,?\\s*N(?:o|omor|umber)\\.?\\s*(?:\\d+|X+)(?:\\s*,?\\s*(?:(?:${MONTHS})\\s+)?\\(?\\s*(?:\\d{4}|\\d{2,3}[Xx]{1,2}|[Xx]{4})\\s*\\)?)?`, "i");
  /** paragraf header berisi "Vol. 1 No. 1 (2026)" (teks boleh terpecah di banyak run) -> penanda, format tanda baca dipertahankan */
  const issueTokens = (xml) => issueScan(xml);
  function spaceAligned(xml) {
    return xml.replace(/<w:p\b[^>]*>(?:(?!<\/w:p>)[\s\S])*?<\/w:p>/g, (pp) => {
      if (/<w:txbx|<w:drawing|<w:pict/.test(pp)) return pp;
      const txt = [...pp.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((m) => m[1]).join("");
      if (!/^[ \u00a0]{8,}\S/.test(txt)) return pp;
      // buang spasi di depan (lintas run)
      let left = true;
      let out = pp.replace(/(<w:t(?:\s[^>]*)?>)([^<]*)(<\/w:t>)/g, (m, o, t, c) => { if (!left) return m; const t2 = t.replace(/^[ \u00a0]+/, ""); if (t2) left = false; return o + t2 + c; });
      if (/<w:jc\b/.test(out)) out = out.replace(/<w:jc w:val="[^"]*"\/>/, '<w:jc w:val="right"/>');
      else if (/<w:pPr>/.test(out)) out = out.replace(/<w:pPr>([\s\S]*?)(<w:rPr>|<\/w:pPr>)/, (m, x, e) => `<w:pPr>${x}<w:jc w:val="right"/>${e}`);
      else out = out.replace(/^(<w:p\b[^>]*>)/, '$1<w:pPr><w:jc w:val="right"/></w:pPr>');
      return out;
    });
  }
  /** pindai paragraf tingkat atas (tanpa terpotong oleh paragraf di dalam kotak teks) dan ganti "Vol. 1 No. 1 (2026)" dengan penanda */
  function issueScan(xml) {
    const re = /<(\/?)(w:p|w:r|w:txbxContent)\b[^>]*?(\/?)>/g;
    let m, txbx = 0, pStart = -1, rStart = -1, rDepth = 0;
    const paras = [];
    let runs = [];
    while ((m = re.exec(xml))) {
      const close = m[1] === "/", self = m[3] === "/", tag = m[2];
      if (tag === "w:txbxContent") { txbx += close ? -1 : self ? 0 : 1; continue; }
      if (txbx > 0) continue;
      if (tag === "w:p") {
        if (!close && !self) { pStart = m.index; runs = []; }
        else if (close && pStart >= 0) { paras.push({ s: pStart, e: m.index + m[0].length, runs }); pStart = -1; }
        continue;
      }
      if (tag === "w:r" && pStart >= 0) {
        if (!close && !self) { if (rDepth === 0) rStart = m.index; rDepth++; }
        else if (close) { rDepth--; if (rDepth === 0 && rStart >= 0) { runs.push({ s: rStart, e: m.index + m[0].length }); rStart = -1; } }
      }
    }
    for (const P of paras.reverse()) {
      let rs = P.runs.map((r) => { const x = xml.slice(r.s, r.e); return { s: r.s, e: r.e, x, drawing: /<w:drawing|<w:pict|<mc:AlternateContent|<w:fldChar|<w:instrText/.test(x), rpr: (/^<w:r\b[^>]*>\s*(<w:rPr>[\s\S]*?<\/w:rPr>)/.exec(x) || [])[1] || "", text: [...x.matchAll(/<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>/g)].map((y) => y[1]).join("") }; });
      const keep = rs.filter((r) => r.drawing); // logo dsb. yang terselip di antara run "202" | [gambar] | "7" (AIEDS) tidak boleh ikut terhapus
      rs = rs.filter((r) => !r.drawing);
      let pos = 0; rs.forEach((r) => { r.a = pos; pos += r.text.length; r.b = pos; });
      const tx = rs.map((r) => r.text).join("");
      const mm = RE_ISSUE.exec(tx);
      if (!mm) continue;
      const a = mm.index, b = a + mm[0].length;
      const cov = rs.filter((r) => r.b > a && r.a < b);
      if (!cov.length) continue;
      let k = 0; const tok = ["{{VOL}}", "{{NO}}", "{{YEAR}}"];
      const mid = mm[0].replace(new RegExp(`(?<=Vol(?:ume)?\\.?\\s*|N(?:o|omor|umber)\\.?\\s*|\\(\\s*|,\\s*|(?:${MONTHS})\\s+)(?:\\d+[Xx]*|[Xx]+)`, "gi"), () => tok[k++] || "");
      const f = cov[0], l = cov[cov.length - 1];
      const rVol = cov.find((r) => /\S/.test(r.text)) || f;
      const pre = f.text.slice(0, a - f.a), post = l.text.slice(b - l.a);
      const rep = (pre ? run(unesc(pre), f.rpr) : "") + run(mid, rVol.rpr) + (post ? run(unesc(post), l.rpr) : "");
      const inside = keep.filter((r) => r.s > f.s && r.e < l.e).map((r) => r.x).join("");
      xml = xml.slice(0, f.s) + rep + inside + xml.slice(l.e);
    }
    return xml;
  }
  const unesc = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
  function je3sKop(src) {
    const anchors = [...src.matchAll(/<wp:anchor\b[\s\S]*?<\/wp:anchor>/g)].filter((m) => m[0].includes("{{PAGES}}") || m[0].includes("{{DOI}}"));
    if (!anchors.length) return src;
    const emu = Math.round(KOP_TOP_CM * 360000), pt = Math.round(KOP_TOP_CM / 2.54 * 72 * 100) / 100;
    for (const m of anchors.reverse()) {
      const a = m[0].replace(/<wp:positionV relativeFrom="[^"]*">\s*<wp:posOffset>-?\d+<\/wp:posOffset>\s*<\/wp:positionV>/,
        `<wp:positionV relativeFrom="page"><wp:posOffset>${emu}</wp:posOffset></wp:positionV>`);
      src = src.slice(0, m.index) + a + src.slice(m.index + m[0].length);
    }
    // cadangan VML (Word lama): posisi yang sama, dan buang o:gfxdata (salinan lama isi kotak dari naskah contoh)
    src = src.replace(/<v:shape\b[^>]*>/g, (tag) => {
      if (!/mso-position-vertical-relative:text/.test(tag) || !/margin-top:-/.test(tag)) return tag;
      return tag.replace(/margin-top:-?[\d.]+pt/, `margin-top:${pt}pt`).replace("mso-position-vertical-relative:text", "mso-position-vertical-relative:page").replace(/\s+o:gfxdata="[^"]*"/, "");
    });
    // paragraf judul (yang memuat kotak kop): spasi sebelum agar judul mulai ±4,1 cm dari tepi atas kertas
    const top = +((/<w:pgMar\b[^>]*w:top="(\d+)"/.exec(src) || [])[1] || 1440);
    const before = Math.max(0, Math.round(TITLE_TOP_CM / 2.54 * 1440 - top));
    // paragraf judul = paragraf badan dokumen yang memuat kotak kop dan {{TITLE}} (bukan paragraf di dalam kotak teks)
    const i = src.indexOf("{{TITLE}}"), kop = src.indexOf("{{PAGES}}");
    const re = /<w:p(?:\s[^>]*)?>/g; re.lastIndex = src.indexOf("<w:body>");
    const pm = re.exec(src);
    if (i < 0 || !pm || !(pm.index < kop && kop < i)) return src;
    const pe = pm.index + pm[0].length;
    const pPrM = /^<w:pPr>([\s\S]*?)<\/w:pPr>/.exec(src.slice(pe));
    const sp = `<w:spacing w:before="${before}" w:after="0"/>`;
    if (pPrM) {
      let inner = pPrM[1].replace(/<w:spacing\b[^>]*\/>/, "");
      // urutan skema: spacing sesudah pStyle/keepNext/…/numPr/pBdr/shd/tabs/suppressAutoHyphens, sebelum ind/jc/rPr
      const k = inner.search(/<w:(ind|contextualSpacing|mirrorIndents|suppressOverlap|jc|textDirection|textAlignment|textboxTightWrap|outlineLvl|divId|cnfStyle|rPr|sectPr|pPrChange)\b/);
      inner = k < 0 ? inner + sp : inner.slice(0, k) + sp + inner.slice(k);
      src = src.slice(0, pe) + `<w:pPr>${inner}</w:pPr>` + src.slice(pe + pPrM[0].length);
    } else src = src.slice(0, pe) + `<w:pPr>${sp}</w:pPr>` + src.slice(pe);
    return src;
  }

  function makeProfile(baseProfile, info, name) {
    const p = JSON.parse(JSON.stringify(baseProfile));
    p.name = name;
    p.journal = Object.assign({}, p.journal, { name: info.journalName, abbrev: info.abbrev });
    const found = info.sections.filter((s) => s.key);
    if (found.length >= 3) {
      p.sections = p.sections.filter((s) => s.kind === "abstract" || found.some((f) => f.key === s.key)).map((s) => {
        const f = found.find((x) => x.key === s.key);
        return f ? Object.assign({}, s, { title: f.title }, f.optional ? { optional: true } : {}) : s;
      });
    }
    p.custom = { id: info.id, layout: info.layout, doiPrefix: info.doiPrefix, dateFormat: info.dateFormat || "", citeVolumeItalic: !!info.citeVolumeItalic, keywordSep: info.keywordSep || "",
      kwPeriod: info.kwPeriod !== false, noDoi: !!info.noDoi, corrMark: info.corrMark || "" };
    return p;
  }

  /** info tambahan untuk TplDocgen.generate({ journalInfo }) dari profil jurnal tambahan */
  const journalInfoOf = (profile) => (profile && profile.custom ? { doiPrefix: profile.custom.doiPrefix, dateFormat: profile.custom.dateFormat || undefined, citeVolumeItalic: profile.custom.citeVolumeItalic, keywordSep: profile.custom.keywordSep || undefined,
  kwPeriod: profile.custom.kwPeriod, noDoi: profile.custom.noDoi || undefined, corrMark: profile.custom.corrMark || undefined } : {});

  return { build, makeProfile, journalInfoOf, dateFormatOf, guessLayout };
});
