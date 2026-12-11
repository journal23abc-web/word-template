/* Browser author workflow for JEPSI. No Office.js or manuscript uploads. */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory(require("./engine.js"), require("./docgen.js"));
  else root.JepsiAuthorModel = factory(root.TplEngine, root.TplDocgen);
})(typeof self !== "undefined" ? self : this, function (E, D) {
  "use strict";
  const MAX_FILE_BYTES = 20 * 1024 * 1024, MAX_UNPACKED_BYTES = 80 * 1024 * 1024;
  const clone = (v) => JSON.parse(JSON.stringify(v));
  const plain = (runs) => (runs || []).map((r) => r.text || "").join("");
  const esc = (s) => String(s || "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  function profile() { const p = E.clone(E.presetFor("jepsi")); p.layout.keepAppendix = true; return p; }
  function* nodes(n) { for (const c of n.children || []) { if (c.name) { yield c; yield* nodes(c); } } }
  const nodeText = (n) => n.text != null ? n.text : (n.children || []).map(nodeText).join("");

  async function inspectSource(bytes, JSZip) {
    if (bytes.byteLength > MAX_FILE_BYTES) throw new Error("Choose a DOCX file smaller than 20 MB.");
    let zip;
    try { zip = await JSZip.loadAsync(bytes); }
    catch (_) { throw new Error("This file could not be read. Use a valid, unencrypted .docx file saved by Word."); }
    const entries = Object.values(zip.files);
    const size = entries.reduce((n, f) => n + (f._data && f._data.uncompressedSize || 0), 0);
    if (size > MAX_UNPACKED_BYTES || entries.length > 2000) throw new Error("This document is too large to process in the browser. Reduce its size in Word and try again.");
    if (!zip.file("word/document.xml") || !zip.file("[Content_Types].xml")) throw new Error("This file is not a Word .docx document.");
    const ct = await zip.file("[Content_Types].xml").async("string");
    if (!ct.includes("application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml")) throw new Error("Use a standard .docx document, not a macro-enabled file or an old .doc file.");
    return zip;
  }

  function normalizeBlocks(blocks) {
    const out = [];
    (blocks || []).forEach((b) => {
      const copy = clone(b);
      if (copy.kind === "p" && copy.drawings && copy.drawings.length) {
        const drawings = copy.drawings; delete copy.drawings;
        if (plain(copy.runs).trim()) out.push(copy);
        out.push({ kind: "figure", drawings });
      } else out.push(copy);
    });
    return out;
  }

  function create(checked) {
    const model = { meta: clone(checked.meta), sections: {}, extras: [], notices: [] };
    profile().sections.filter((s) => s.kind !== "abstract").forEach((s) => { model.sections[s.key] = normalizeBlocks(checked.analysis.map.parts[s.key]); });
    model.extras = checked.analysis.map.extras.map((x) => Object.assign({}, x, { blocks: normalizeBlocks(x.blocks) }));
    const xml = checked.analysis.src.docXml;
    if (/<c:chart\b|<dgm:relIds\b|<w:object\b/.test(xml)) model.notices.push("Embedded charts, SmartArt and OLE objects require checking in Word. This formatter keeps a marked position for unsupported objects.");
    if (/<w:(?:footnoteReference|endnoteReference)\b/.test(xml)) model.notices.push("Footnotes and endnotes are not imported by the current JEPSI engine. Move their text into the manuscript in Word before using this tool.");
    if (/<w:ins\b|<w:del\b/.test(xml)) model.notices.push("Tracked changes are flattened: inserted text is kept and deleted text is excluded. Resolve tracked changes in Word first if this is not what you intend.");
    if (Object.values(checked.analysis.src.rels).some((r) => r.mode === "External" && /\/image$/.test(r.type))) model.notices.push("Some images are linked rather than embedded in the source document. Embed them in Word for a self-contained manuscript.");
    model.meta.editorial = { year: "", volume: "", number: "", pages: "", doi: "" };
    return model;
  }

  function analysisFor(analysis, model) {
    return Object.assign({}, analysis, { map: Object.assign({}, analysis.map, {
      parts: clone(model.sections), extras: clone(model.extras),
    }) });
  }

  // Replace text across Word's split runs without rebuilding its formatting.
  function replaceText(xml, expression, replacement) {
    const tt = [...nodes(D.parseXml(xml))].filter((n) => n.name === "w:t");
    let pos = 0;
    const spans = tt.map((n) => { const text = nodeText(n), a = pos; pos += text.length; return { n, text, a, b: pos }; });
    const full = spans.map((s) => s.text).join("");
    const re = new RegExp(expression.source, expression.flags.includes("g") ? expression.flags : expression.flags + "g");
    const matches = [...full.matchAll(re)].map((m) => ({ a: m.index, b: m.index + m[0].length, text: typeof replacement === "function" ? replacement(m[0]) : replacement }));
    const edits = [];
    spans.forEach((s) => {
      let text = s.text;
      const hits = matches.filter((m) => m.a < s.b && m.b > s.a);
      hits.reverse().forEach((m) => { const a = Math.max(0, m.a - s.a), b = Math.min(text.length, m.b - s.a); text = text.slice(0, a) + (m.a >= s.a ? m.text : "") + text.slice(b); });
      if (text !== s.text) {
        const raw = xml.slice(s.n.s, s.n.e), end = raw.indexOf(">");
        edits.push({ a: s.n.s, b: s.n.e, text: raw.slice(0, end + 1) + esc(text) + "</w:t>" });
      }
    });
    edits.sort((a, b) => b.a - a.a).forEach((e) => { xml = xml.slice(0, e.a) + e.text + xml.slice(e.b); });
    return xml;
  }

  async function authorSkeleton(bytes, meta, JSZip) {
    const zip = await JSZip.loadAsync(bytes);
    const ed = meta.editorial || {};
    const issue = [ed.volume, ed.number, ed.year].every((s) => String(s || "").trim()) ? ` Vol. ${ed.volume} No. ${ed.number} (${ed.year})` : "";
    for (const name of Object.keys(zip.files).filter((n) => /^word\/header\d*\.xml$/.test(n))) {
      let xml = await zip.file(name).async("string");
      xml = replaceText(xml, /\s*Vol\.?\s*\d+\s*No\.?\s*\d+\s*\(\d{4}\)/i, issue);
      xml = replaceText(xml, /;?\s*P-ISSN:\s*X{4}\s*-\s*X{4}/i, "");
      zip.file(name, xml);
    }
    if (zip.file("word/footer3.xml")) zip.file("word/footer3.xml", replaceText(await zip.file("word/footer3.xml").async("string"), /^3$/, "1"));
    if (zip.file("word/settings.xml")) {
      let xml = await zip.file("word/settings.xml").async("string");
      xml = xml.replace(/<w:updateFields\b[^>]*\/>/g, "").replace("</w:settings>", '<w:updateFields w:val="true"/></w:settings>');
      zip.file("word/settings.xml", xml);
    }
    return zip;
  }

  async function finalize(zip, meta) {
    // The skeleton's cached page/word counts belong to its example manuscript.
    if (zip.file("docProps/app.xml")) {
      let xml = await zip.file("docProps/app.xml").async("string");
      xml = xml.replace(/<(Pages|Words|Characters|CharactersWithSpaces|Lines|Paragraphs|TotalTime)>[\s\S]*?<\/\1>/g, "");
      zip.file("docProps/app.xml", xml);
    }
    zip.file("docProps/core.xml", '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      `<dc:title>${esc(meta.title)}</dc:title><dc:creator>${esc((meta.authors || []).map((a) => a.name).join(", "))}</dc:creator><cp:lastModifiedBy>JEPSI Manuscript Studio</cp:lastModifiedBy>` +
      `<dcterms:modified xsi:type="dcterms:W3CDTF">${new Date().toISOString()}</dcterms:modified></cp:coreProperties>`);
    return zip;
  }

  async function generate(analysis, model, skeleton, JSZip) {
    const sk = await authorSkeleton(skeleton, model.meta, JSZip);
    const result = await D.generate({ analysis: analysisFor(analysis, model), skeleton: sk, meta: clone(model.meta), profile: profile(), base: "jepsi", JSZip, placeholders: "empty" });
    await finalize(result.zip, model.meta);
    return result;
  }

  function missing(model) {
    const m = model.meta, p = profile();
    const list = [];
    if (!String(m.title || "").trim()) list.push({ key: "metadata", label: "Article title", required: true });
    if (!(m.authors || []).some((a) => String(a.name || "").trim())) list.push({ key: "metadata", label: "Authors", required: true });
    if (!(m.abstract || []).some((runs) => plain(runs).trim())) list.push({ key: "abstract", label: "Abstract", required: true });
    if (!(m.affiliations || []).some((a) => String(a || "").trim())) list.push({ key: "metadata", label: "Affiliations" });
    if (!String(m.email || "").trim()) list.push({ key: "metadata", label: "Corresponding email" });
    if (!(m.keywords || []).length) list.push({ key: "abstract", label: "Keywords" });
    if ((m.authors || []).some((a) => (a.aff || []).some((n) => !Number.isInteger(n) || n < 1 || n > (m.affiliations || []).length))) list.push({ key: "metadata", label: "Valid author affiliation numbers" });
    p.sections.filter((s) => s.kind !== "abstract").forEach((s) => {
      if (!(model.sections[s.key] || []).some((b) => b.kind !== "p" || b.math || plain(b.runs).trim())) list.push({ key: s.key, label: s.title });
    });
    (model.extras || []).forEach((s, i) => { if (!(s.blocks || []).some((b) => b.kind !== "p" || b.math || plain(b.runs).trim())) list.push({ key: "extra-" + i, label: s.title }); });
    return list;
  }

  function safeLink(url) { return /^(https?:\/\/|mailto:)/i.test(String(url || "").trim()) ? String(url).trim() : ""; }
  function fileName(name) { return String(name || "manuscript").replace(/\.docx$/i, "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").slice(0, 160) + "_JEPSI.docx"; }
  return { MAX_FILE_BYTES, MAX_UNPACKED_BYTES, profile, inspectSource, create, analysisFor, generate, authorSkeleton, missing, safeLink, fileName, plain, clone, esc, normalizeBlocks, replaceText };
});
