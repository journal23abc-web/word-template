(function () {
  "use strict";
  const $ = (s) => document.querySelector(s);
  const M = window.JepsiAuthorModel, E = window.TplEngine, D = window.TplDocgen, TM = window.TplMeta;
  const esc = M.esc;
  let current = null, loadId = 0, skeletonPromise = null, frameReady = null;
  const MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
  const frame = $("#previewFrame");
  const journal = window.JepsiAuthorContext.resolve(location.search, location.href);
  applyJournalIdentity();

  function applyJournalIdentity() {
    const vars = { primary: "--accent", button: "--purple", deep: "--deep", background: "--canvas", tint: "--tint" };
    Object.entries(vars).forEach(([key, css]) => document.documentElement.style.setProperty(css, journal.colors[key]));
    document.documentElement.style.setProperty("--app-font", window.JepsiAuthorContext.FONTS[journal.font]);
    document.documentElement.dataset.font = journal.font;
    document.title = "Manuscript Template | " + journal.acronym;
    $("#pageTitle").textContent = journal.name;
    $("#journalLink").textContent = journal.acronym;
    $("#journalLink").href = journal.journalUrl; $("#backLink").href = journal.journalUrl;
    $("#continueSubmission").href = journal.submitUrl;
    document.querySelectorAll("[data-journal-route]").forEach((link) => { link.href = window.JepsiAuthorContext.journalRoute(journal.journalUrl,link.dataset.journalRoute); });
    const logo = $("#journalLogo"), fallback = $("#logoFallback");
    fallback.textContent = journal.acronym; logo.alt = journal.acronym;
    const noLogo = () => { logo.hidden = true; fallback.hidden = false; };
    logo.addEventListener("error", noLogo);
    if (journal.icon) { logo.src = journal.icon; $("#journalFavicon").href = journal.icon; }
    else { noLogo(); $("#journalFavicon").removeAttribute("href"); }
    if (journal.heroImage) {
      const alpha = (hex, opacity) => (hex.length === 4 ? "#" + hex.slice(1).split("").map((c) => c + c).join("") : hex) + opacity;
      $(".intro").style.backgroundImage = 'linear-gradient(90deg,' + alpha(journal.colors.deep,"f2") + ',' + alpha(journal.colors.button,"c2") + '),url(' + JSON.stringify(journal.heroImage) + ')';
    }
  }

  function showError(message) { $("#error").textContent = message || ""; $("#error").hidden = !message; }
  function errorMessage(error) {
    const known = String(error && error.message || error || "");
    if (/^Choose |^This |^Use |^The template|^The browser|^Enter |^Add /.test(known)) return known;
    console.error("JEPSI formatter:", error);
    return "The manuscript could not be formatted. Check that it opens correctly in Word, save it as .docx, and try again.";
  }
  function step(id) {
    ["Upload", "Edit", "Download"].forEach((s) => { const el = $("#step" + s); el.removeAttribute("aria-current"); el.classList.toggle("complete", ["Upload", "Edit", "Download"].indexOf(s) < ["Upload", "Edit", "Download"].indexOf(id)); });
    $("#step" + id).setAttribute("aria-current", "step");
  }
  function getSkeleton() {
    if (!skeletonPromise) skeletonPromise = fetch("templates/jepsi.docx").then((r) => { if (!r.ok) throw new Error("The template could not be loaded. Reload this page and try again."); return r.arrayBuffer(); }).catch((e) => { skeletonPromise = null; throw e; });
    return skeletonPromise;
  }
  function initFrame() {
    frameReady = new Promise((resolve) => {
      frame.onload = () => {
        const doc = frame.contentDocument;
        doc.addEventListener("click", (event) => { if (event.target.closest("a")) event.preventDefault(); });
        resolve(doc);
      };
      frame.srcdoc = '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src \'none\'; img-src data: blob:; font-src data: blob:; style-src \'unsafe-inline\';"><style>body{margin:0;background:transparent}.docx-wrapper{background:transparent!important;padding:0!important}.docx-wrapper>section.docx{margin:0 0 20px!important;box-shadow:0 1px 6px #201d3520!important}a{pointer-events:none}img{max-width:100%}</style></head><body><div id="docxStyles"></div><div id="docxBody"></div></body></html>';
    });
    return frameReady;
  }
  function fitPreview() {
    const doc = frame.contentDocument;
    if (!doc || !doc.body) return;
    const width = 840, available = Math.max(200, $("#previewViewport").clientWidth - 24);
    const chosen = $("#zoom").value;
    const scale = chosen === "fit" ? Math.min(1, available / width) : +chosen;
    frame.style.height = "1px";
    const height = Math.max(430, doc.documentElement.scrollHeight, doc.body.scrollHeight);
    frame.style.width = width + "px"; frame.style.height = height + "px";
    frame.style.transform = `scale(${scale})`;
    $("#previewStage").style.width = width * scale + "px";
    $("#previewStage").style.height = height * scale + "px";
  }
  async function renderPreview(blob, session) {
    const doc = await frameReady;
    if (current !== session) return;
    await window.docx.renderAsync(blob, doc.querySelector("#docxBody"), doc.querySelector("#docxStyles"), {
      className: "docx", inWrapper: true, breakPages: true, ignoreLastRenderedPageBreak: true,
      renderHeaders: true, renderFooters: true, renderAltChunks: false, renderComments: false,
      useBase64URL: true, ignoreFonts: false, experimental: false,
    });
    if (current !== session) return;
    // The generated document may carry a source image relationship. The frame
    // also has a restrictive CSP, but remove external images before display.
    doc.querySelectorAll("img").forEach((img) => { if (!/^(data:|blob:)/i.test(img.getAttribute("src") || "")) img.removeAttribute("src"); });
    doc.querySelectorAll("a").forEach((a) => { const href = M.safeLink(a.getAttribute("href")); if (href) a.setAttribute("href", href); else a.removeAttribute("href"); });
    await new Promise((resolve) => requestAnimationFrame(resolve));
    fitPreview();
    doc.querySelectorAll("img").forEach((img) => { img.addEventListener("load", fitPreview, { once: true }); });
  }

  function requiredMissing(s) { return M.missing(s.model).filter((m) => m.required); }
  function updateDownload(s) {
    const disabled = current !== s || s.loading || !!s.submitting || !s.result || s.result.rev !== s.rev || !!requiredMissing(s).length;
    $("#download").disabled = disabled; $("#submitManuscript").disabled = disabled;
    $("#download").title = requiredMissing(s).length ? "Add the article title, authors and abstract before downloading." : "Download the latest formatted manuscript";
    $("#submitManuscript").title = requiredMissing(s).length ? "Add the article title, authors and abstract before continuing." : "Download your DOCX, then open the journal submission page";
  }
  function changed(s) {
    s.rev++; s.dirty = true;
    $("#generationStatus").textContent = "Changes waiting for preview…";
    updateDownload(s); renderReview(s); updateWordCount(s);
    clearTimeout(s.timer); s.timer = setTimeout(() => regenerate(s), 700);
  }
  async function regenerate(s, force) {
    if (current !== s) return;
    clearTimeout(s.timer);
    if (s.running) return s.running;
    if (!force && s.result && s.result.rev === s.rev) return;
    s.running = (async () => {
      do {
        const rev = s.rev, snapshot = M.clone(s.model);
        $("#generationStatus").textContent = "Updating your DOCX preview…";
        $("#previewViewport").setAttribute("aria-busy", "true");
        updateDownload(s);
        try {
          const result = await M.generate(s.analysis, snapshot, await getSkeleton(), window.JSZip);
          const blob = await result.zip.generateAsync({ type: "blob", mimeType: MIME, compression: "DEFLATE" });
          if (current !== s) return;
          if (rev !== s.rev) continue;
          s.result = { blob, rev, report: result.report };
          try {
            await renderPreview(blob, s);
            if (current === s && rev === s.rev) $("#generationStatus").textContent = "Preview up to date";
          } catch (error) {
            if (current === s && rev === s.rev) $("#generationStatus").textContent = "Preview unavailable. Your DOCX is ready to download.";
            console.error("JEPSI preview:", error);
          }
          if (current === s) updateDownload(s);
        } catch (error) {
          if (current !== s) return;
          if (rev !== s.rev) continue;
          s.result = null; updateDownload(s); showError(errorMessage(error));
          $("#generationStatus").textContent = "Formatting failed. Use Refresh preview to try again.";
          break;
        }
      } while (current === s && (!s.result || s.result.rev !== s.rev));
    })();
    try { await s.running; }
    finally { s.running = null; if (current === s) $("#previewViewport").removeAttribute("aria-busy"); }
  }

  function sectionOptions(s) {
    const sections = M.profile().sections.filter((x) => x.kind !== "abstract");
    $("#sectionSelect").innerHTML = '<optgroup label="Article information"><option value="metadata">Title, authors &amp; affiliations</option><option value="abstract">Abstract &amp; keywords</option></optgroup>' +
      '<optgroup label="Manuscript sections">' + sections.map((x) => `<option value="${x.key}">${esc(x.title)}</option>`).join("") + '</optgroup>' +
      (s.model.extras.length ? '<optgroup label="Additional sections">' + s.model.extras.map((x, i) => `<option value="extra-${i}">${esc(x.title)}</option>`).join("") + '</optgroup>' : "");
    $("#sectionSelect").value = s.view;
  }
  function renderReview(s) {
    const missing = M.missing(s.model);
    const found = M.profile().sections.filter((x) => x.kind !== "abstract" && !missing.some((m) => m.key === x.key));
    $("#reviewSummary").textContent = missing.length ? `${missing.length} ${missing.length === 1 ? "item needs" : "items need"} your attention` : "All template sections are present";
    $("#reviewContent").innerHTML = '<p class="review-help">Check that your content was assigned to the correct sections. Empty fields stay empty in the DOCX. Publication dates and declarations are never filled with example data.</p><ul>' +
      missing.map((m) => `<li><button type="button" class="missing-badge" data-view="${esc(m.key)}">${esc(m.label)} · Missing</button></li>`).join("") +
      found.map((m) => `<li><button type="button" data-view="${esc(m.key)}">${esc(m.title)} · Detected</button></li>`).join("") + '</ul>';
  }
  const field = (label, key, value, help, area, full) => `<label class="field${full ? " full" : ""}">${label}${area ? `<textarea rows="${area}" data-field="${key}">${esc(value)}</textarea>` : `<input data-field="${key}" value="${esc(value)}">`}${help ? `<span class="field-help">${help}</span>` : ""}</label>`;
  function renderMetadata(s) {
    const m = s.model.meta;
    s.editorView = null; s.editorDirty = false; s.selection = null;
    $("#editorBody").innerHTML = '<div class="form-grid">' + field("Article title", "title", m.title, "", 3, true) +
      '<div class="form-heading"><strong>Authors</strong><button type="button" id="addAuthor" class="inline-button">+ Add author</button></div><div class="author-list">' +
      (m.authors || []).map((a, i) => `<div class="author-row"><label class="field">Full name<input data-author="${i}" data-property="name" value="${esc(a.name)}"></label><label class="field">Affiliation<input data-author="${i}" data-property="aff" value="${esc((a.aff || []).join(","))}" inputmode="numeric" aria-label="Affiliation numbers for author ${i + 1}"></label><button class="remove-author" type="button" data-remove-author="${i}" aria-label="Remove author ${i + 1}">×</button><label class="field corresponding"><input type="checkbox" data-author="${i}" data-property="corresponding" ${a.corresponding ? "checked" : ""}> Corresponding author</label></div>`).join("") + '</div>' +
      field("Affiliations", "affiliations", (m.affiliations || []).join("\n"), "One affiliation per line. Use the line numbers (1, 2, …) beside each author; separate multiple numbers with commas.", 3, true) +
      field("Corresponding email", "email", m.email, "", 0, true) +
      '<details class="editorial"><summary>Publication details (optional)</summary><p>These fields are for the editorial office. Leave them blank for an unpublished manuscript.</p><div class="form-grid">' +
      [ ["Received", "history.received"], ["Revised", "history.revised"], ["Accepted", "history.accepted"], ["Year", "editorial.year"], ["Volume", "editorial.volume"], ["Issue", "editorial.number"], ["Pages", "editorial.pages"], ["DOI", "editorial.doi"] ].map(([label, key]) => { const [a,b] = key.split("."); return field(label, key, (m[a] || {})[b] || "", "", 0, false); }).join("") + '</div></details></div>';
    $("#editorHint").textContent = "Review the detected title, authors and affiliations.";
  }
  function appendRuns(el, runs) {
    (runs || []).forEach((r) => {
      let n = document.createTextNode(r.text || "");
      [ [r.b, "strong"], [r.i, "em"], [r.sup, "sup"], [r.sub && !r.sup, "sub"] ].forEach(([yes, tag]) => { if (yes) { const e = document.createElement(tag); e.append(n); n = e; } });
      const link = M.safeLink(r.link); if (link) { const a = document.createElement("a"); a.href = link; a.append(n); n = a; }
      el.append(n);
    });
  }
  async function imageData(s, drawing) {
    const ids = [...drawing.matchAll(/\br:(?:embed|id)="([^"]+)"/g)].map((m) => m[1]);
    for (const id of ids) {
      const rel = s.analysis.src.rels[id]; if (!rel || rel.mode === "External" || !/\/image$/.test(rel.type)) continue;
      const path = new URL(rel.target, "https://local.invalid/word/").pathname.slice(1);
      const file = s.analysis.srcZip.file(path); if (!file) continue;
      const ext = path.split(".").pop().toLowerCase(), type = { png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", gif: "image/gif", svg: "image/svg+xml", webp: "image/webp" }[ext];
      if (type) return `data:${type};base64,${await file.async("base64")}`;
    }
    return "";
  }
  function objectElement(block, s, id) {
    const figure = document.createElement("figure"); figure.className = "preserved-object"; figure.contentEditable = "false"; figure.dataset.locked = id;
    const label = document.createElement("span"); label.className = "object-label";
    if (block.math) {
      label.textContent = "Equation · preserved in DOCX";
      try {
        const ast = block.math.ast || window.TplMath.ommlXmlToAst(block.math.omml);
        if (ast) figure.innerHTML = '<math xmlns="http://www.w3.org/1998/Math/MathML" display="block">' + window.TplMath.toMathML(ast) + '</math>';
        else figure.append(document.createTextNode(M.plain(block.runs) || "Equation"));
      } catch (_) { figure.append(document.createTextNode("Equation")); }
    } else {
      label.textContent = "Image · preserved in DOCX";
      (block.drawings || []).forEach((drawing) => { imageData(s, drawing).then((url) => { if (!url || current !== s || !figure.isConnected) return; const img = document.createElement("img"); img.src = url; img.alt = "Imported manuscript figure"; figure.prepend(img); }); });
    }
    figure.append(label); return figure;
  }
  function tableElement(b, id) {
    const table = document.createElement("table"); table.dataset.block = id;
    const tbody = document.createElement("tbody"); table.append(tbody);
    const rich = b.rich || b.rows.map((row) => row.map((c) => ({ paras: [[{ text: c }]], span: 1 })));
    rich.forEach((row, ri) => {
      const tr = document.createElement("tr"); tbody.append(tr);
      row.forEach((cell, ci) => {
        if (cell.vMerge === "continue") return;
        const td = document.createElement("td"); td.dataset.row = String(ri); td.dataset.cell = String(ci); td.colSpan = cell.span || 1;
        if (cell.vMerge === "restart") {
          let more = ri + 1;
          while (rich[more] && rich[more][ci] && rich[more][ci].vMerge === "continue") more++;
          td.rowSpan = more - ri;
        }
        (cell.paras && cell.paras.length ? cell.paras : [[]]).forEach((runs) => { const p = document.createElement("p"); appendRuns(p, runs); if (!p.firstChild) p.append(document.createElement("br")); td.append(p); });
        tr.append(td);
      });
    });
    return table;
  }
  function viewBlocks(s) {
    if (s.view === "abstract") return (s.model.meta.abstract || []).map((runs) => ({ kind: "p", tag: "p", runs }));
    return s.view.startsWith("extra-") ? s.model.extras[+s.view.slice(6)].blocks : s.model.sections[s.view] || [];
  }
  function titleFor(s) { return s.view === "abstract" ? "ABSTRACT" : s.view.startsWith("extra-") ? s.model.extras[+s.view.slice(6)].title : (M.profile().sections.find((x) => x.key === s.view) || {}).title; }
  function renderRich(s) {
    const host = $("#editorBody"); host.innerHTML = "";
    if (s.view === "abstract") {
      const div = document.createElement("div"); div.className = "form-grid"; div.innerHTML = field("Keywords", "keywords", (s.model.meta.keywords || []).join("; "), "Separate keywords with semicolons.", 0, true); host.append(div);
    }
    const caption = document.createElement("h3"); caption.className = "section-caption"; caption.textContent = titleFor(s); host.append(caption);
    const root = document.createElement("div"); root.className = "rich-editor"; root.contentEditable = "true"; root.setAttribute("role", "textbox"); root.setAttribute("aria-multiline", "true"); root.setAttribute("aria-label", "Edit " + titleFor(s)); root.dataset.placeholder = "Type or paste this section here…"; root.spellcheck = true;
    s.originals = new Map(); s.originalHtml = new Map();
    viewBlocks(s).forEach((b, i) => {
      const id = "b" + i; s.originals.set(id, M.clone(b)); let el;
      if (b.kind === "table") el = tableElement(b, id);
      else if (b.kind === "figure" || b.math) el = objectElement(b, s, id);
      else { el = document.createElement(/^h[1-6]$/.test(b.tag) ? (+b.tag[1] <= 2 ? "h2" : "h3") : "p"); el.dataset.block = id; appendRuns(el, b.runs); }
      root.append(el); s.originalHtml.set(id, el.outerHTML);
    });
    host.append(root); s.editorView = s.view; s.editorDirty = false; s.selection = null; $("#paragraphStyle").value = "p";
    $("#editorHint").textContent = "Edit text and table cells here. Images and equations keep their original objects.";
  }
  function readTextBlocks(el) {
    const parsed = E.parseHtml(el.outerHTML || "<p>" + esc(el.textContent) + "</p>", DOMParser);
    return parsed.blocks.filter((b) => b.kind === "p");
  }
  function readTable(el, s) {
    const original = s.originals.get(el.dataset.block);
    if (original && original.rich) {
      const b = M.clone(original);
      el.querySelectorAll("td[data-row],th[data-row]").forEach((td) => { if (td.closest("table") !== el) return; const c = (b.rich[+td.dataset.row] || [])[+td.dataset.cell]; if (c) c.paras = readTextBlocks(td).map((p) => p.runs); });
      b.rows = b.rich.map((row) => row.map((c) => (c.paras || []).map(M.plain).join(" "))); return b;
    }
    const rich = [...el.rows].map((row) => [...row.cells].map((c) => ({ paras: readTextBlocks(c).map((p) => p.runs), span: c.colSpan || 1, vMerge: null })));
    return { kind: "table", rich, rows: rich.map((row) => row.map((c) => c.paras.map(M.plain).join(" "))) };
  }
  function flushRich(s) {
    const root = $("#editorBody .rich-editor"); if (!root || !s.editorDirty || s.editorView !== s.view) return;
    const blocks = [];
    for (const el of root.childNodes) {
      if (el.nodeType === 3) { if (el.textContent.trim()) blocks.push({ kind: "p", tag: "p", html: true, runs: [{ text: el.textContent }] }); continue; }
      if (el.nodeType !== 1) continue;
      if (el.dataset.locked && s.originals.has(el.dataset.locked)) { blocks.push(M.clone(s.originals.get(el.dataset.locked))); continue; }
      if (el.dataset.block && s.originals.has(el.dataset.block) && s.originalHtml.get(el.dataset.block) === el.outerHTML) { blocks.push(M.clone(s.originals.get(el.dataset.block))); continue; }
      if (el.tagName === "TABLE") { blocks.push(readTable(el, s)); continue; }
      const original = s.originals.get(el.dataset.block);
      const parsed = readTextBlocks(el);
      parsed.forEach((b, i) => { if (original && i === 0 && M.plain(original.runs) === M.plain(b.runs) && JSON.stringify(original.runs) === JSON.stringify(b.runs)) blocks.push(M.clone(original)); else blocks.push(b); });
    }
    if (s.view === "abstract") s.model.meta.abstract = blocks.filter((b) => b.kind === "p").map((b) => b.runs);
    else if (s.view.startsWith("extra-")) s.model.extras[+s.view.slice(6)].blocks = blocks;
    else s.model.sections[s.view] = blocks;
    s.editorDirty = false;
  }
  function updateWordCount(s) {
    const words = s.view === "metadata" ? "" : viewBlocks(s).map((b) => b.kind === "table" ? b.rows.map((r) => r.join(" ")).join(" ") : M.plain(b.runs)).join(" ").trim();
    $("#wordCount").textContent = words ? TM.words(words) + " words" : "";
  }
  function showView(s, key) {
    if (current !== s) return;
    flushRich(s); s.view = key; $("#sectionSelect").value = key;
    $("#formatToolbar").hidden = key === "metadata";
    if (key === "metadata") renderMetadata(s); else renderRich(s);
    $("#editorBody").scrollTop = 0; updateWordCount(s);
  }
  function updateField(s, el) {
    const m = s.model.meta, fieldName = el.dataset.field;
    if (fieldName) {
      if (fieldName === "affiliations") m.affiliations = el.value.split(/\r?\n/).map((v) => v.trim()).filter(Boolean);
      else if (fieldName === "keywords") m.keywords = TM.splitKeywords(el.value);
      else if (fieldName.includes(".")) { const [a,b] = fieldName.split("."); m[a] = m[a] || {}; m[a][b] = a === "history" ? (TM.normDate(el.value) || "") : el.value.trim(); }
      else m[fieldName] = el.value;
    }
    if (el.dataset.author != null) {
      const author = m.authors[+el.dataset.author], key = el.dataset.property;
      if (key === "aff") author.aff = el.value.split(/[\s,;]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0);
      else author[key] = key === "corresponding" ? el.checked : el.value;
    }
  }

  async function openFile(file) {
    if (!file) return;
    const id = ++loadId; showError("");
    if (!/\.docx$/i.test(file.name)) { showError("Choose a .docx file. Save old .doc files as .docx in Word first."); return; }
    if (file.size > M.MAX_FILE_BYTES) { showError("Choose a DOCX file smaller than 20 MB."); return; }
    $("#loading").hidden = false;
    try {
      const zip = await M.inspectSource(await file.arrayBuffer(), window.JSZip);
      const checked = await D.analyze({ source: zip, profile: M.profile(), JSZip: window.JSZip });
      if (id !== loadId) return;
      const s = { file, analysis: checked.analysis, model: M.create(checked), view: "metadata", rev: 0, result: null, running: null, timer: null, dirty: false, originals: new Map() };
      if (current) clearTimeout(current.timer);
      current = s;
      $("#submissionNotice").hidden = true;
      $("#uploadPanel").hidden = true; $("#workspace").hidden = false;
      $("#fileName").textContent = file.name;
      $("#documentSummary").textContent = "JEPSI template · " + checked.sections.filter((x) => x.found).length + " sections detected";
      $("#importNotices").hidden = !s.model.notices.length;
      $("#importNotices").innerHTML = s.model.notices.length ? "<strong>Check these document features before using the result.</strong><ul>" + s.model.notices.map((n) => "<li>" + esc(n) + "</li>").join("") + "</ul>" : "";
      sectionOptions(s); renderReview(s); showView(s, "metadata"); step("Edit");
      updateDownload(s); initFrame(); await regenerate(s);
    } catch (error) { if (id === loadId) showError(errorMessage(error)); }
    finally { if (id === loadId) { $("#loading").hidden = true; $("#fileInput").value = ""; } }
  }
  async function download() {
    const s = current; if (!s) return;
    flushRich(s); showError("");
    if (requiredMissing(s).length) { showError("Add the article title, at least one author and an abstract before downloading."); $("#reviewPanel").open = true; return; }
    await regenerate(s);
    if (current !== s || !s.result || s.result.rev !== s.rev) return false;
    const url = URL.createObjectURL(s.result.blob), link = document.createElement("a"); link.href = url; link.download = M.fileName(s.file.name); document.body.append(link); link.click(); link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30000);
    s.dirty = false; step("Download");
    return true;
  }

  function submissionLock(s, locked) {
    s.submitting = locked;
    if (current !== s) return;
    $("#panes").inert = locked; $("#replaceFile").disabled = locked;
    $("#workspace").classList.toggle("submitting", locked);
    $("#submitLabel").textContent = locked ? "Opening journal…" : "Submit Manuscript";
    updateDownload(s);
  }
  async function submitManuscript() {
    const s = current;
    if (!s || s.submitting || requiredMissing(s).length) return;
    submissionLock(s, true);
    try {
      if (!(await download()) || current !== s) { submissionLock(s, false); return; }
      $("#submissionNotice").hidden = false;
      $("#submissionStatus").textContent = "Your DOCX download has started. Opening the journal submission page…";
      // A browser download has no completion event exposed to page scripts.
      // Allow its handoff to the download manager before navigating away.
      s.submissionTimer = setTimeout(() => {
        if (current !== s) return;
        try { location.assign(journal.submitUrl); }
        catch (_) { $("#submissionStatus").textContent = "Your DOCX was prepared. Continue to the journal to upload it."; }
        s.submissionFallback = setTimeout(() => { if (current === s) { submissionLock(s, false); $("#submissionStatus").textContent = "Continue to the journal and upload your downloaded DOCX to finish your submission."; } },2000);
      },1200);
    } catch (error) { submissionLock(s, false); showError(errorMessage(error)); }
  }

  function executeCommand(command, value) {
    const s = current, root = $("#editorBody .rich-editor");
    if (!s || !root) return;
    const sel = window.getSelection(), range = s.selection;
    if ((!sel.anchorNode || !root.contains(sel.anchorNode)) && !range) return;
    root.focus();
    if (range && root.contains(range.commonAncestorContainer)) { sel.removeAllRanges(); sel.addRange(range); }
    const revision = s.rev;
    if (document.execCommand(command, false, value) && revision === s.rev) { s.editorDirty = true; flushRich(s); changed(s); }
  }

  ["chooseFile", "replaceFile"].forEach((id) => $("#" + id).addEventListener("click", () => $("#fileInput").click()));
  $("#fileInput").addEventListener("change", (e) => openFile(e.target.files[0]));
  const drop = $("#uploadPanel");
  ["dragenter", "dragover"].forEach((name) => drop.addEventListener(name, (e) => { e.preventDefault(); drop.classList.add("drag"); }));
  ["dragleave", "drop"].forEach((name) => drop.addEventListener(name, (e) => { e.preventDefault(); drop.classList.remove("drag"); }));
  drop.addEventListener("drop", (e) => { if (e.dataTransfer.files.length > 1) showError("Choose one Word document at a time."); else openFile(e.dataTransfer.files[0]); });
  document.addEventListener("dragover", (e) => e.preventDefault());
  document.addEventListener("drop", (e) => e.preventDefault());
  $("#download").addEventListener("click", download);
  $("#submitManuscript").addEventListener("click", submitManuscript);
  $("#refreshPreview").addEventListener("click", () => { if (current) { showError(""); regenerate(current, true); } });
  $("#sectionSelect").addEventListener("change", (e) => { if (current) showView(current, e.target.value); });
  $("#reviewContent").addEventListener("click", (e) => { const button = e.target.closest("[data-view]"); if (button && current) { showView(current, button.dataset.view); setMobileView("editor"); $("#sectionSelect").focus(); } });
  $("#editorBody").addEventListener("input", (event) => { const s = current; if (!s) return; if (event.target.closest(".rich-editor")) { s.editorDirty = true; flushRich(s); } else updateField(s, event.target); changed(s); });
  $("#editorBody").addEventListener("click", (event) => {
    if (event.target.closest(".rich-editor a")) event.preventDefault();
    const s = current; if (!s) return;
    if (event.target.closest("#addAuthor")) { s.model.meta.authors.push({ name: "", aff: [], corresponding: !s.model.meta.authors.length }); renderMetadata(s); changed(s); $("#editorBody [data-author='" + (s.model.meta.authors.length - 1) + "']").focus(); }
    const remove = event.target.closest("[data-remove-author]");
    if (remove) { s.model.meta.authors.splice(+remove.dataset.removeAuthor, 1); renderMetadata(s); changed(s); }
  });
  // Native commands retain the browser's editing undo stack. Pasted content is
  // plain text, so remote images and source HTML never enter the editing DOM.
  $("#editorBody").addEventListener("paste", (event) => {
    if (!event.target.closest(".rich-editor")) return;
    event.preventDefault(); executeCommand("insertText", event.clipboardData.getData("text/plain"));
  });
  document.addEventListener("selectionchange", () => {
    const root = $("#editorBody .rich-editor"), sel = window.getSelection();
    if (current && root && sel.rangeCount && root.contains(sel.anchorNode) && root.contains(sel.focusNode)) {
      current.selection = sel.getRangeAt(0).cloneRange();
      const el = sel.anchorNode.nodeType === 1 ? sel.anchorNode : sel.anchorNode.parentElement;
      const heading = el.closest("h2,h3"); $("#paragraphStyle").value = heading ? heading.tagName.toLowerCase() : "p";
    }
  });
  $("#formatToolbar").addEventListener("mousedown", (e) => { if (e.target.closest("button")) e.preventDefault(); });
  $("#formatToolbar").addEventListener("click", (e) => { const button = e.target.closest("[data-command]"); if (button) executeCommand(button.dataset.command, null); });
  $("#paragraphStyle").addEventListener("change", (e) => executeCommand("formatBlock", e.target.value));
  $("#addSection").addEventListener("click", () => { $("#sectionTitle").value = ""; $("#sectionDialog").showModal(); });
  $("#cancelSection").addEventListener("click", () => $("#sectionDialog").close());
  $("#sectionForm").addEventListener("submit", (e) => { e.preventDefault(); if (!current) return; const title = $("#sectionTitle").value.trim(); if (!title) return; flushRich(current); current.model.extras.push({ title: title.toUpperCase(), blocks: [] }); const key = "extra-" + (current.model.extras.length - 1); sectionOptions(current); showView(current, key); changed(current); $("#sectionDialog").close(); $(".rich-editor").focus(); });
  function setMobileView(view) { $("#panes").dataset.view = view; [ ["showEditor", "editor"], ["showPreview", "preview"] ].forEach(([id, key]) => { $("#" + id).classList.toggle("active", key === view); $("#" + id).setAttribute("aria-pressed", String(key === view)); }); if (view === "preview") requestAnimationFrame(fitPreview); }
  $("#showEditor").addEventListener("click", () => setMobileView("editor")); $("#showPreview").addEventListener("click", () => setMobileView("preview"));
  $("#zoom").addEventListener("change", fitPreview);
  new ResizeObserver(fitPreview).observe($("#previewViewport"));
  window.addEventListener("beforeunload", (e) => { if (current && current.dirty) { e.preventDefault(); e.returnValue = ""; } });
})();
