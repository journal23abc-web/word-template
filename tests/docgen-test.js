// node tests/docgen-test.js <dir berisi naskah uji>  — uji Templating (TplDocgen) untuk JEPSI, IJOBER, JE3S
const fs = require("fs"), path = require("path"), assert = require("assert");
const JSZip = require(process.env.JSZIP || "/opt/node-tools/node_modules/jszip");
global.TplMath = require("../src/math.js");
const E = require("../src/engine.js"); global.TplEngine = E;
global.TplMeta = require("../src/meta.js");
const G = require("../src/docgen.js");
const dir = process.argv[2] || "/home/claude/j";
const sk = fs.readFileSync(path.join(__dirname, "../src", G.SKELETONS.jepsi));
const CASES = [
  { file: "m.docx", name: "003 Algorithmic", refs: 88, tables: 2, extras: ["ACKNOWLEDGMENTS", "CONFLICT OF INTEREST", "FUNDING"], missing: ["AUTHOR CONTRIBUTION STATEMENT", "AI DISCLOSURE STATEMENT"], minItems: { method: 20, rd: 90 }, authors: ["Umar Garba", "Philip Abayomi Olorunfemi"], affs: 2, email: "umargarba10@gmail.com", kw: 6, cite: "Garba, U., & Olorunfemi, P. A. (" },
  { file: "t.docx", name: "JEPSI 98–113 (contoh)", refs: 56, tables: 2, extras: [], missing: [], minItems: { method: 20, rd: 15 }, authors: ["Khalida Nasreen", "Tanimu Umar", "Muhammad Tanveer Afzal"], affs: 3, email: "nasreengul78@gmail.com", kw: 4, cite: "Nasreen, K., Umar, T., & Afzal, M. T. (" },
  { file: "b.docx", name: "Banik (JEPSI)", refs: 69, tables: 4, extras: [], missing: [], minItems: { method: 30, rd: 60 }, authors: ["Sunanda Banik", "Baidurya Roy"], affs: 1, email: "profkassim05@gmail.com", kw: 4, cite: "Banik, S., & Roy, B. (" },
];
let fail = 0;
(async () => {
  for (const c of CASES) {
    const f = path.join(dir, c.file);
    if (!fs.existsSync(f)) { console.log("lewati", c.name); continue; }
    try {
      const r = await G.generate({ source: fs.readFileSync(f), skeleton: sk, profile: E.presetFor("jepsi"), JSZip, base: "jepsi" });
      const rp = r.report;
      assert.strictEqual(rp.references, c.refs, "jumlah referensi");
      assert.strictEqual(rp.tables, c.tables, "jumlah tabel");
      assert.deepStrictEqual(rp.extras.map((x) => x.title), c.extras, "bagian tambahan");
      assert.deepStrictEqual(rp.missing, c.missing, "bagian berisi teks contoh");
      const it = Object.fromEntries(rp.sections.map((s) => [s.key, s.items]));
      for (const [k, n] of Object.entries(c.minItems)) assert.ok(it[k] >= n, `${k}: ${it[k]} item < ${n}`);
      const order = rp.outline.map((o) => o.title);
      assert.deepStrictEqual(order.slice(0, 4), ["INTRODUCTION", "METHOD", "RESULTS AND DISCUSSION", "CONCLUSION"]);
      assert.strictEqual(order[order.length - 1], "REFERENCES");
      const m = rp.meta;
      assert.deepStrictEqual(m.authors.map((a) => a.name), c.authors, "penulis");
      assert.strictEqual(m.affiliations.length, c.affs, "jumlah afiliasi");
      assert.strictEqual(m.email, c.email, "e-mail");
      assert.strictEqual(m.keywords.length, c.kw, "jumlah keywords");
      assert.ok(["title", "authors", "affiliations", "email", "abstract", "keywords"].every((k) => rp.front[k] === "naskah"), "halaman depan harus dari naskah: " + JSON.stringify(rp.front));
      const doc = await r.zip.file("word/document.xml").async("string");
      assert.ok(!/\{\{[A-Z]+\}\}/.test(doc), "penanda {{…}} masih ada");
      assert.ok(doc.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").includes(c.cite), "To cite tidak sesuai");
      assert.ok(!doc.includes("{{BODY}}"), "penanda {{BODY}} masih ada");
      if (c.file !== "t.docx") assert.ok(!/Nasreen|Taunsa|nasreengul/.test(doc), "data penulis contoh asli bocor");
      const rels = await r.zip.file("word/_rels/document.xml.rels").async("string");
      const ids = new Set([...rels.matchAll(/Id="([^"]+)"/g)].map((m) => m[1]));
      for (const m of doc.matchAll(/r:(?:id|embed|link)="([^"]+)"/g)) assert.ok(ids.has(m[1]), "relasi hilang: " + m[1]);
      const dp = [...doc.matchAll(/<wp:docPr [^>]*id="(\d+)"/g)].map((m) => m[1]);
      assert.strictEqual(new Set(dp).size, dp.length, "id gambar (docPr) ganda");
      fs.writeFileSync(path.join(require("os").tmpdir(), "docgen-" + c.file), await r.zip.generateAsync({ type: "nodebuffer" }));
      console.log(`✓ ${c.name}: ${rp.outline.map((o) => o.title.split(" ")[0] + "=" + o.items).join(" ")}`);
    } catch (e) { fail++; console.log(`✗ ${c.name}: ${e.message}`); }
  }
  // IJOBER: naskah copyedit contoh (FIX1) dibuat ulang dari isinya sendiri + naskah lain
  const skI = fs.readFileSync(path.join(__dirname, "../src", G.SKELETONS.ijober));
  const IJ = [
    { file: process.env.IJ_FIX1 || "/home/claude/ij/fix1.docx", name: "IJOBER FIX1 (contoh)", refs: 43, tables: 7, figures: 1, links: 92,
      authors: ["Donny Arif Kurniawan", "Driana Leniwati"], affLine: "1,2Universitas Muhammadiyah Malang, Malang, Indonesia", dates: "(Received: 30.06.2026; Revised: 10.08.2026; Accepted: 20.08.2026)",
      heads: ["1.1 Hypothesis Development", "2.6 Qualitative Method", "3.5 Qualitative Findings", "3.6 Discussion"], notNumbered: ["Theme 1: Three-Lines-of-Defense Risk Governance (supports H1)"] },
    { file: process.env.IJ_V4 || "/home/claude/ij/v4.docx", name: "IJOBER v4 (Raspati et al.)", refs: 85, tables: 11, figures: 2, links: 271,
      authors: ["Galih Raspati", "Ce Gunawan", "Yuyun Yuniati"], affLine: "1Management Study Program, Faculty of Economics and Business, Universitas Sains Indonesia, Bekasi, West Java, Indonesia",
      heads: ["1.2 Direct Effects (H1–H6)", "3.1 Results", "3.2 Discussion"], notNumbered: ["Respondent Profile"] },
  ];
  for (const c of IJ) {
    if (!fs.existsSync(c.file)) { console.log("lewati", c.name); continue; }
    try {
      const r = await G.generate({ source: fs.readFileSync(c.file), skeleton: skI, profile: E.presetFor("ijober"), JSZip, base: "ijober" });
      const rp = r.report;
      assert.strictEqual(rp.references, c.refs, "jumlah referensi");
      assert.strictEqual(rp.tables, c.tables, "jumlah tabel");
      assert.strictEqual(rp.figures, c.figures, "jumlah gambar");
      assert.ok(rp.citations.links >= c.links, `tautan sitasi ${rp.citations.links} < ${c.links}`);
      assert.deepStrictEqual(rp.meta.authors.map((a) => a.name), c.authors, "penulis");
      const doc = await r.zip.file("word/document.xml").async("string");
      const paras = doc.split("</w:p>").map((x) => x.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim());
      assert.ok(paras.includes(c.affLine), "baris afiliasi IJOBER: " + c.affLine);
      if (c.dates) assert.ok(paras.includes(c.dates), "baris tanggal IJOBER");
      c.heads.forEach((h) => assert.ok(paras.includes(h), "sub-heading bernomor: " + h));
      c.notNumbered.forEach((h) => assert.ok(paras.includes(h), "sub-heading tanpa nomor: " + h));
      assert.ok(!/\{\{[A-Z]+\}\}/.test(doc), "penanda {{…}} masih ada");
      const bms = [...doc.matchAll(/<w:bookmarkStart [^>]*w:name="([^"]+)"/g)].map((m) => m[1]);
      assert.strictEqual(new Set(bms).size, bms.length, "bookmark ganda");
      [...doc.matchAll(/w:anchor="([^"]+)"/g)].forEach((m) => assert.ok(bms.includes(m[1]), "tautan tanpa bookmark: " + m[1]));
      console.log(`✓ ${c.name}: ${rp.outline.map((o) => o.title.split(" ").slice(0, 2).join(" ") + "=" + o.items).join(" ")} | tautan ${rp.citations.links}`);
    } catch (e) { fail++; console.log(`✗ ${c.name}: ${e.message}`); }
  }
  // jurnal tambahan dari file contoh (TplSkeleton): STDS (tata letak JEPSI) + contoh JEPSI/IJOBER sendiri
  global.TplDocgen = G;
  const S = require("../src/skeleton.js");
  const SK = [
    { file: process.env.STDS || "/home/claude/fam/c.docx", layout: "jepsi", name: "STDS (contoh baru)", journal: "Social Transformation, Data and Society", abbrev: "STDS", doi: "10.66053/stds",
      concl: "CONCLUSIONS", date: "January, 14 2026", leak: /Eyong|akorolly|Bamenda/ },
    { file: path.join(dir, "t.docx"), layout: "jepsi", name: "JEPSI lewat file contoh", journal: "Journal of Education Psychology and Social Development", abbrev: "JEPSI", concl: "CONCLUSION", leak: /Nasreen|nasreengul|Taunsa/ },
    { file: process.env.IJ_FIX1 || "/home/claude/ij/fix1.docx", layout: "ijober", name: "IJOBER lewat file contoh", abbrev: "IJOBER", concl: "4. CONCLUSIONS AND SUGGESTION", leak: /donnyarvisu|Leniwati/ },
    { file: process.env.COMIT || "/home/claude/nw/s.docx", layout: "jepsi", name: "COMIT lewat file contoh", journal: "Computational Media and Immersive Technologies", abbrev: "COMIT", concl: "CONCLUSIONS", date: "April 18, 2026", leak: /Yundong|ethanwu|Quanzhou/ },
    { file: process.env.JE3S || "/home/claude/je/je.docx", layout: "je3s", name: "JE3S lewat file contoh", journal: "Journal of Economic Education and Entrepreneurship Studies", abbrev: "JE3S", doi: "10.62794/je3s", concl: "CONCLUSIONS", date: "April 18, 2026", leak: /Wicaksono|Leniwati|nurlillah/ },
  ];
  for (const c of SK) {
    if (!fs.existsSync(c.file)) { console.log("lewati", c.name); continue; }
    try {
      assert.strictEqual(await S.guessLayout(fs.readFileSync(c.file), JSZip), c.layout, "tebakan tata letak");
      const b = await S.build({ sample: fs.readFileSync(c.file), layout: c.layout, JSZip });
      b.info.id = "t";
      if (c.journal) assert.strictEqual(b.info.journalName, c.journal, "nama jurnal");
      assert.strictEqual(b.info.abbrev, c.abbrev, "singkatan");
      if (c.doi) assert.strictEqual(b.info.doiPrefix, c.doi, "awalan DOI");
      const sk = await b.zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
      assert.ok(sk.length < 600 * 1024, "kerangka terlalu besar: " + sk.length);
      const prof = S.makeProfile(E.presetFor(c.layout), b.info, c.abbrev);
      const r = await G.generate({ source: fs.readFileSync(path.join(dir, "m.docx")), skeleton: sk, profile: prof, JSZip, base: c.layout, journalInfo: S.journalInfoOf(prof) });
      const all = await Promise.all(Object.keys(r.zip.files).filter((n) => /\.(xml|rels)$/.test(n)).map((n) => r.zip.file(n).async("string")));
      assert.ok(!all.some((x) => c.leak.test(x)), "data penulis contoh terbawa");
      const doc = all[Object.keys(r.zip.files).filter((n) => /\.(xml|rels)$/.test(n)).indexOf("word/document.xml")];
      const paras = doc.split("</w:p>").map((x) => x.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim());
      assert.ok(paras.includes(c.concl), "judul bagian dari contoh: " + c.concl);
      if (c.date) assert.ok(paras.some((x) => x.endsWith(c.date)), "format tanggal contoh");
      if (c.journal && c.layout === "jepsi") assert.ok(paras.some((x) => x.startsWith("To cite") && x.includes(c.journal) && (!c.doi || x.includes(c.doi))), "To cite memakai nama jurnal & DOI contoh");
      assert.strictEqual(r.report.references, 88, "referensi 003");
      console.log(`✓ ${c.name}: ${b.info.abbrev}, ${Math.round(sk.length / 1024)} KB, bagian: ${b.info.sections.map((x) => x.title).join(" | ")}`);
    } catch (e) { fail++; console.log(`✗ ${c.name}: ${e.message}`); }
  }
  // COMIT bawaan: naskah COMIT 77–98 dibuat ulang dari dirinya sendiri, dan naskah 003 dengan template COMIT
  const CM = process.env.COMIT || "/home/claude/nw/s.docx";
  for (const c of [{ file: CM, name: "COMIT (contoh sendiri)", refs: 32, links: 66, r1: "[1] J. B. Bayer, P. Triệu, and N. B. Ellison, “Social media elements, ecologies, and effects,” Annual Review of Psychology, vol. 71, pp. 471–497, 2020, doi: 10.1146/annurev-psych-010419-050944.", s1: "view information produced by their social connections [1], [2].", cite: "Wu, Y., Lin, R., Kong, W., Lv, T., Chen, Y., & Wu, J. (2026). Associations between fitness-related social media usage motivations and fitness management behaviors among university students. Computational Media and Immersive Technologies, 1(1), 77–98." },
    { file: path.join(dir, "m.docx"), name: "003 sebagai COMIT", refs: 88, links: 120, r1: "[1] M. Bond et al., “A meta systematic review of artificial intelligence in higher education: A call for increased ethics, collaboration, and rigour,” International Journal of Educational Technology in Higher Education, vol. 21, Art. no. 4, 2024, doi: 10.1186/s41239-023-00436-z.", s1: "Kestin et al. [5] demonstrated", cite: "Garba, U., & Olorunfemi, P. A. (2026). Algorithmic social insulation: Generative AI tutoring, social anxiety, and undergraduate alienation. Computational Media and Immersive Technologies, 1(1), 77–98." }]) {
    if (!fs.existsSync(c.file)) { console.log("lewati", c.name); continue; }
    try {
      const skc = fs.readFileSync(path.join(__dirname, "../src", G.SKELETONS.comit));
      const r = await G.generate({ source: fs.readFileSync(c.file), skeleton: skc, profile: E.presetFor("comit"), JSZip, base: "comit", editorial: { volume: "1", number: "1", year: "2026", pages: "77–98", doi: "" } });
      const rp = r.report;
      assert.strictEqual(rp.references, c.refs, "jumlah referensi");
      assert.strictEqual(rp.citations.links, c.links, "jumlah tautan sitasi");
      assert.deepStrictEqual(rp.citations.unmatched, [], "sitasi tanpa pasangan");
      const doc = await r.zip.file("word/document.xml").async("string");
      assert.ok(!/\{\{[A-Z0-9]+\}\}/.test(doc), "penanda tersisa");
      const paras = doc.split("</w:p>").map((x) => x.replace(/<w:br\/>/g, "\n").replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim());
      // gaya IEEE: [n] urut kemunculan, daftar pustaka IEEE bernomor
      assert.ok(rp.ieee && rp.ieee.converted, "dikonversi ke IEEE");
      assert.ok(paras.includes(c.r1), "entri IEEE [1]: " + paras.find((x) => x.startsWith("[1] ")));
      assert.ok(paras.some((x) => x.includes(c.s1)), "sitasi [n] di teks");
      const nums = paras.filter((x) => /^\[\d+\] /.test(x)).map((x) => +/^\[(\d+)\]/.exec(x)[1]);
      assert.deepStrictEqual(nums, nums.map((_, k) => k + 1), "daftar pustaka urut 1..n");
      const hc = paras.find((x) => x.startsWith("To cite this article"));
      assert.strictEqual(hc, "To cite this article: " + c.cite, "To cite (tanpa DOI)");
      assert.ok(paras.some((x) => /^Received: \w+ \d{1,2}, \d{4}\nRevised: \w+ \d{1,2}, \d{4}\nAccepted: \w+ \d{1,2}, \d{4}$/.test(x)), "Article History tiga baris");
      const kw = paras.filter((x) => /;$/.test(x)).length;
      assert.ok(kw >= 2 && !paras.some((x) => /^[A-Z][a-z ]+\.$/.test(x) && x.length < 40), "kata kunci per baris tanpa titik akhir");
      const hdr = (await r.zip.file("word/header3.xml").async("string")).replace(/<[^>]+>/g, "");
      assert.ok(hdr.includes("Vol. 1 No. 1 (2026)") && !hdr.includes("{{"), "header halaman 1: Vol. 1 No. 1 (2026)");
      const bms = [...doc.matchAll(/w:bookmarkStart [^>]*w:name="([^"]+)"/g)].map((m) => m[1]);
      [...doc.matchAll(/w:anchor="([^"]+)"/g)].forEach((m) => assert.ok(bms.includes(m[1]), "tautan tanpa bookmark: " + m[1]));
      console.log(`✓ ${c.name}: ${rp.outline.map((o) => o.title.split(" ")[0] + "=" + o.items).join(" ")} | tautan ${rp.citations.links}`);
    } catch (e) { fail++; console.log(`✗ ${c.name}: ${e.message}`); }
  }
  // template penulis (bukan naskah copyedit) "seperti JEPSI": JIMNS + naskah Paper 81 (tabel dikumpulkan di akhir naskah)
  const JT = process.env.JIMNS || "/home/claude/jm/t.docx", JP = process.env.P81 || "/home/claude/jm/p.docx";
  if (fs.existsSync(JT) && fs.existsSync(JP)) {
    try {
      const S = require("../src/skeleton.js");
      const b = await S.build({ sample: fs.readFileSync(JT), layout: "jepsi", JSZip });
      const info = b.info;
      assert.strictEqual(info.journalName, "Journal of Integrated Mathematical and Natural Science");
      assert.ok(info.citeVolumeItalic, "volume miring di To cite");
      const ack = info.sections.find((x) => x.key === "ack");
      assert.ok(ack && ack.title === "AKNOWLEDGMENT" && ack.optional, "(IF ANY) dibuang, bagian opsional");
      const skd = await b.zip.file("word/document.xml").async("string");
      const fp = skd.split("{{BODY}}")[0].split("</w:p>").map((x) => x.replace(/<[^>]+>/g, "").trim()).filter(Boolean);
      assert.ok(!fp.some((x) => /cambria|written in english/i.test(x)), "catatan petunjuk template terbuang: " + fp.filter((x) => /cambria|written/i.test(x)));
      const h3 = (await b.zip.file("word/header3.xml").async("string")).replace(/<[^>]+>/g, "");
      assert.ok(h3.includes("Vol. {{VOL}} No. {{NO}} ({{YEAR}})"), "header Vol. X No. X (202X) -> penanda");
      const sk = await b.zip.generateAsync({ type: "nodebuffer" });
      const prof = S.makeProfile(E.presetFor("jepsi"), Object.assign({ id: "jimns" }, info), "JIMNS");
      const r = await G.generate({ source: fs.readFileSync(JP), skeleton: sk, profile: prof, JSZip, base: "jepsi", journalInfo: S.journalInfoOf(prof), editorial: { volume: "1", number: "1", year: "2026", pages: "1–15", doi: "" } });
      const rp = r.report;
      const doc = await r.zip.file("word/document.xml").async("string");
      const paras = doc.split("</w:p>").map((x) => x.replace(/<[^>]+>/g, "").trim());
      assert.ok(paras.some((x) => /^Alyas Ali Chaichi1\*, Sarbiland Durrani2, Munir Ahmad Khan Gasura1, Izba Zaheer1$/.test(x)), "baris penulis");
      assert.ok(paras.includes("1International Relations, Muslim Youth (MY) University, Islamabad, Pakistan"), "afiliasi tanpa gelar");
      assert.ok(!rp.outline.some((o) => /AKNOWLEDGMENT/.test(o.title)), "bagian opsional tidak diberi isi contoh");
      const concl = rp.outline.find((o) => o.title === "CONCLUSIONS");
      assert.ok(concl && concl.items <= 5, "tabel tidak menumpuk di CONCLUSIONS: " + (concl && concl.items));
      const iT1 = paras.findIndex((x) => /^Table 1\./.test(x)), iMent = paras.findIndex((x) => /\(Table 1\)/.test(x)), iConcl = paras.indexOf("CONCLUSIONS");
      assert.ok(iMent >= 0 && iT1 > iMent && iT1 < iConcl, "Table 1 sesudah paragraf yang menyebutnya");
      assert.ok(rp.extras.some((x) => x.title === "AVAILABILITY OF DATA AND MATERIALS"), "pernyataan penutup = bagian tambahan");
      const f2 = await r.zip.file("word/footer2.xml").async("string");
      assert.ok(/<w:jc w:val="right"\/>/.test(f2) && !/<w:t[^>]*>\s{8,}/.test(f2), "footer rata kanan tanpa deretan spasi");
      console.log(`✓ JIMNS (template penulis) + Paper 81: ${rp.outline.map((o) => o.title.split(" ")[0] + "=" + o.items).join(" ")}`);
    } catch (e) { fail++; console.log(`✗ JIMNS + Paper 81: ${e.message}`); }
  } else console.log("lewati JIMNS");
  // naskah yang sudah bergaya IEEE ([1] …) dengan gaya judul salinan ("Heading 11"/"Heading 21") dan "Keywords." di akhir abstrak
  const EEG = process.env.EEG || "/home/claude/eeg/n.docx";
  if (fs.existsSync(EEG)) {
    try {
      const skc = fs.readFileSync(path.join(__dirname, "../src", G.SKELETONS.comit));
      const r = await G.generate({ source: fs.readFileSync(EEG), skeleton: skc, profile: E.presetFor("comit"), JSZip, base: "comit" });
      const rp = r.report;
      assert.deepStrictEqual(rp.sections.map((x) => x.title), ["INTRODUCTION", "METHOD", "RESULTS AND DISCUSSION", "CONCLUSIONS", "REFERENCES"]);
      assert.ok(rp.headings >= 18, "sub-heading terbaca: " + rp.headings);
      assert.strictEqual(rp.references, 48);
      assert.ok(rp.ieee && rp.ieee.native, "IEEE asli dikenali");
      assert.ok(rp.citations.links >= 55 && rp.citations.cited === 48 && !rp.citations.unmatched.length, JSON.stringify(rp.citations).slice(0, 200));
      assert.strictEqual(rp.front.keywords, "naskah", "kata kunci dari akhir abstrak");
      const doc = await r.zip.file("word/document.xml").async("string");
      const paras = doc.split("</w:p>").map((x) => x.replace(/<[^>]+>/g, "").trim());
      assert.ok(paras.includes("Self-Assessment Manikin") && !paras.some((x) => /Keywords\. Affective/.test(x)), "Keywords. dipisah dari abstrak");
      assert.ok(paras.some((x) => x.startsWith("[1] A. J. Casson")) && doc.includes('w:name="Ref1"') && doc.includes('w:anchor="Ref1"'), "bookmark & tautan [1]");
      console.log(`✓ EEG (IEEE asli): ${rp.sections.map((x) => x.title.split(" ")[0] + "=" + x.items).join(" ")} | tautan ${rp.citations.links}`);
    } catch (e) { fail++; console.log(`✗ EEG (IEEE asli): ${e.message}`); }
  } else console.log("lewati EEG");
  // header Vol/No ikut data terbitan (kerangka dari file contoh)
  try {
    const skc = fs.readFileSync(path.join(__dirname, "../src", G.SKELETONS.comit));
    const r = await G.generate({ source: fs.readFileSync(path.join(dir, "m.docx")), skeleton: skc, profile: E.presetFor("comit"), JSZip, base: "comit", editorial: { volume: "2", number: "3", year: "2027", pages: "1–20", doi: "https://doi.org/10.1/x" } });
    const hdr = (await r.zip.file("word/header3.xml").async("string")).replace(/<[^>]+>/g, "");
    assert.ok(hdr.includes("Vol. 2 No. 3 (2027)"), hdr.slice(0, 120));
    const doc = (await r.zip.file("word/document.xml").async("string")).replace(/<[^>]+>/g, "");
    assert.ok(doc.includes("Technologies, 2(3), 1–20. https://doi.org/10.1/x"), "DOI ditulis bila diisi");
    console.log("✓ COMIT: header Vol. 2 No. 3 (2027) & DOI bila diisi");
  } catch (e) { fail++; console.log(`✗ COMIT header/DOI: ${e.message}`); }
  // JE3S bawaan: naskah copyedit JE3S dibuat ulang dari dirinya sendiri, dan naskah 003 dengan template JE3S
  const JE = process.env.JE3S || "/home/claude/je/je.docx";
  for (const c of [{ file: JE, name: "JE3S (contoh sendiri)", refs: 35, links: 51, title: "Internal Audit and Accounting", run: "Wicaksono & Leniwati | Journal of Economic Education and Entrepreneurship Studies, " },
    { file: path.join(dir, "m.docx"), name: "003 sebagai JE3S", refs: 88, links: 119, title: "Algorithmic Social Insulation", run: "Garba & Olorunfemi | Journal of Economic Education and Entrepreneurship Studies, " }]) {
    if (!fs.existsSync(c.file)) { console.log("lewati", c.name); continue; }
    try {
      const skj = fs.readFileSync(path.join(__dirname, "../src", G.SKELETONS.je3s));
      const r = await G.generate({ source: fs.readFileSync(c.file), skeleton: skj, profile: E.presetFor("je3s"), JSZip, base: "je3s", editorial: { volume: "7", number: "4", year: "2026", pages: "179–190", doi: "https://doi.org/10.62794/je3s.v7i4.421" } });
      const rp = r.report;
      assert.strictEqual(rp.references, c.refs, "jumlah referensi");
      assert.strictEqual(rp.citations.links, c.links, "jumlah tautan sitasi");
      assert.deepStrictEqual(rp.citations.unmatched, [], "sitasi tanpa pasangan");
      assert.deepStrictEqual(rp.outline.map((o) => o.title).slice(0, 4), ["INTRODUCTION", "METHOD", "RESULTS AND DISCUSSION", "CONCLUSIONS"]);
      const doc = await r.zip.file("word/document.xml").async("string");
      assert.ok(!/\{\{[A-Z0-9]+\}\}/.test(doc), "penanda tersisa");
      const paras = doc.split("</w:p>").map((x) => x.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim());
      assert.ok(paras.some((x) => x.includes(c.title)), "judul");
      assert.ok(paras.some((x) => /^Received: \w+ \d{1,2}, \d{4}; Revised: \w+ \d{1,2}, \d{4}; Accepted: \w+ \d{1,2}, \d{4}$/.test(x)), "baris tanggal JE3S");
      assert.ok(paras.some((x) => x.startsWith("Abstract:")) && paras.some((x) => /^Keywords?: [A-Z]/.test(x)), "Abstract:/Keywords:");
      const hc = paras.find((x) => x.startsWith("How to Cite:"));
      assert.ok(hc && hc.includes("Journal of Economic Education and Entrepreneurship Studies, 7(4), 179–190. https://doi.org/10.62794/je3s.v7i4.421"), "How to Cite: " + hc);
      assert.ok(paras.some((x) => x.includes("Vol. 07, No. 04,") && x.includes("pp. 179-190")), "kop jurnal Vol./No./pp.");
      assert.ok(doc.includes('<wp:positionV relativeFrom="page"><wp:posOffset>500400</wp:posOffset>'), "kotak kop ±1,4 cm dari tepi atas kertas");
      assert.ok(/<w:body><w:p\b[^>]*><w:pPr>(?:(?!<\/w:pPr>).)*<w:spacing w:before="884"/.test(doc), "judul mulai ±4,1 cm dari tepi atas kertas");
      const hdr = (await r.zip.file("word/header1.xml").async("string")).replace(/<[^>]+>/g, "").replace(/&amp;/g, "&");
      assert.ok(hdr.includes(c.run + "2026, 7(4): 179–190"), "header berjalan: " + hdr);
      const rels = await r.zip.file("word/_rels/document.xml.rels").async("string");
      assert.ok(rels.includes('Target="https://doi.org/10.62794/je3s.v7i4.421"') && !rels.includes("{{"), "tautan DOI kop jurnal");
      const bms = [...doc.matchAll(/w:bookmarkStart [^>]*w:name="([^"]+)"/g)].map((m) => m[1]);
      [...doc.matchAll(/w:anchor="([^"]+)"/g)].forEach((m) => assert.ok(bms.includes(m[1]), "tautan tanpa bookmark: " + m[1]));
      console.log(`✓ ${c.name}: ${rp.outline.map((o) => o.title.split(" ")[0] + "=" + o.items).join(" ")} | tautan ${rp.citations.links}`);
    } catch (e) { fail++; console.log(`✗ ${c.name}: ${e.message}`); }
  }
  // PJER bawaan (v15.0): naskah copyedit dibuat ulang dari dirinya sendiri
  {
    const f = process.env.PJ || "/home/claude/pj/p.docx";
    if (!fs.existsSync(f)) console.log("lewati PJER");
    else try {
      const S = require("../src/skeleton.js");
      assert.strictEqual(await S.guessLayout(fs.readFileSync(f), JSZip), "ijober", "tebakan tata letak");
      const r = await G.generate({ source: fs.readFileSync(f), skeleton: fs.readFileSync(path.join(__dirname, "../src", G.SKELETONS.pjer)), profile: E.presetFor("pjer"), JSZip, base: "pjer", editorial: { volume: "4", number: "4", year: "2026" } });
      const rp = r.report;
      assert.strictEqual(rp.references, 43, "jumlah referensi");
      assert.ok(rp.citations.links >= 86, "tautan sitasi " + rp.citations.links);
      assert.deepStrictEqual(rp.outline.map((o) => o.title), ["1. INTRODUCTION", "2. METHOD", "3. RESULTS AND DISCUSSION", "4. CONCLUSIONS AND SUGGESTIONS", "AUTHOR CONTRIBUTIONS STATEMENT", "AI DISCLOSURE STATEMENT", "REFERENCES"]);
      const doc = await r.zip.file("word/document.xml").async("string");
      assert.ok(!/\{\{[A-Z0-9]+\}\}/.test(doc), "penanda tersisa");
      const paras = doc.split("</w:p>").map((x) => x.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim()).filter(Boolean);
      const front = paras.slice(1, 7);
      assert.deepStrictEqual(front.slice(0, 4), ["Novita Wulandari*1, Dyan Fauziah Suryadi2, Muchtar3, Tony Antonio4",
        "1,2,3Master of Management Study Program, Ciputra School of Economics, Makassar, Indonesia",
        "1Information Technology Education Study Program, Universitas Pendidikan Muhammadiyah Sorong, Southwest Papua, Indonesia",
        "4Universitas Ciputra Surabaya, Surabaya, East Java, Indonesia"], "penulis & instansi (nomor = nomor penulis)");
      assert.ok(paras.includes("(Received: July 10, 2026; Revised: November 03, 2026; Accepted: November 19, 2026)"), "tanggal Month DD, YYYY");
      const ai = paras.indexOf("ABSTRACT"), ak = paras.findIndex((x) => x.startsWith("Keywords:"));
      assert.strictEqual(ak - ai, 2, "abstrak satu paragraf (baris lisensi tidak ikut)");
      assert.ok(paras[ak + 1].startsWith("This is an open access article"), "baris lisensi tetap di template");
      const hx = (await r.zip.file("word/header2.xml").async("string")).replace(/<[^>]+>/g, "");
      assert.ok(hx.includes("Volume 4, Nomor 4, December 2026"), "header Volume/Nomor: " + hx);
      assert.ok(/w:anchor="Braun2019"/.test(doc) && /w:anchor="Braun2021"/.test(doc), "Braun and Clarke (2019, 2021) bertaut ke dua entri");
      assert.ok(/<w:color w:val="0563C1"\/>/.test(doc) && !/w:anchor="[^"]+"[^>]*><w:r><w:rPr>(?:(?!<\/w:rPr>).)*0000FF/.test(doc), "warna tautan sitasi #0563C1");
      console.log(`✓ PJER (contoh sendiri): ${rp.outline.map((o) => o.title.split(" ")[1] || o.title.split(" ")[0]).join(" ")} | tautan ${rp.citations.links}`);
    } catch (e) { fail++; console.log(`✗ PJER (contoh sendiri): ${e.message}`); }
  }
  // AIEDS & AILLCE bawaan (v14.9): naskah copyedit dibuat ulang dari dirinya sendiri
  const J2 = process.env.J2 || "/home/claude/j2";
  for (const c of [{ base: "aieds", file: path.join(J2, "b.docx"), refs: 41, links: 61, title: "Relationship Between Self-Reported AI Literacy", authors: ["Sule Muhammad"], corr: 1,
      ed: { volume: "2", number: "1", year: "2027", pages: "35–49", doi: "https://doi.org/10.66053/aieds.v2i1.76" }, kop: "Vol. 2, No. 1, February 2027", run: "Muhammad│Relationship between self-reported AI….",
      cite: "Muhammad, S. (2027). Relationship between self-reported AI literacy and democratic citizenship behaviour among public senior secondary school students. Artificial Intelligence in Educational Decision Sciences, 2(1), 35–49. https://doi.org/10.66053/aieds.v2i1.76",
      dates: "Received: 22-07-2026Revised: 03-10-2026Accepted: 23-10-2026" },
    { base: "aillce", file: path.join(J2, "a.docx"), refs: 43, links: 99, title: "AI-Supported International Chinese Language Education", authors: ["Weijian Kong", "Ang Wang Deng Zeng", "Hyowon Lee", "Yundong Wu"], corr: 1,
      ed: { volume: "2", number: "1", year: "2027", pages: "92–111", doi: "https://doi.org/10.66053/aillce.v2i1.99" }, kop: "Vol. 2, No. 1, January 2027", run: "Kong et al.│AI-supported international Chinese language….",
      cite: "Kong, W., Zeng, A. W. D., Lee, H., & Wu, Y. (2027). AI-supported international Chinese language education: An integrative narrative review and theory-informed synthesis. Artificial Intelligence in Lifelong and Life-Course Education, 2(1), 92–111. https://doi.org/10.66053/aillce.v2i1.99",
      dates: null }]) {
    const name = `${c.base.toUpperCase()} (contoh sendiri)`;
    if (!fs.existsSync(c.file)) { console.log("lewati", name); continue; }
    try {
      const S = require("../src/skeleton.js");
      assert.strictEqual(await S.guessLayout(fs.readFileSync(c.file), JSZip), "aieds", "tebakan tata letak");
      const r = await G.generate({ source: fs.readFileSync(c.file), skeleton: fs.readFileSync(path.join(__dirname, "../src", G.SKELETONS[c.base])), profile: E.presetFor(c.base), JSZip, base: c.base, editorial: c.ed });
      const rp = r.report;
      assert.strictEqual(rp.references, c.refs, "jumlah referensi");
      assert.strictEqual(rp.citations.links, c.links, "jumlah tautan sitasi");
      assert.deepStrictEqual(rp.citations.unmatched, [], "sitasi tanpa pasangan");
      assert.deepStrictEqual(rp.outline.map((o) => o.title), ["INTRODUCTION", "METHOD", "RESULTS AND DISCUSSION", "CONCLUSION", "AUTHOR CONTRIBUTION STATEMENT", "AI DISCLOSURE STATEMENT", "REFERENCES"]);
      const doc = await r.zip.file("word/document.xml").async("string");
      assert.ok(!/\{\{[A-Z0-9]+\}\}/.test(doc), "penanda tersisa");
      const paras = doc.split("</w:p>").map((x) => x.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").trim());
      assert.ok(paras.some((x) => x.startsWith(c.title)), "judul");
      c.authors.forEach((a) => assert.ok(paras.includes(a), "penulis " + a));
      assert.strictEqual((doc.match(/<w:sym w:font="Wingdings" w:char="F02A"\/>/g) || []).length, c.corr + 1, "✉ penulis korespondensi + baris Correspondence");
      assert.ok(/<w:r><w:rPr>[^]*?<w:b\/>[^]*?<\/w:rPr><w:t[^>]*>Purpose – <\/w:t>/.test(doc) || /<w:b\/>(?:(?!<\/w:r>).)*>Purpose –/.test(doc), "label abstrak tebal");
      if (c.dates) assert.ok(paras.includes(c.dates), "tanggal dd-mm-yyyy (satu paragraf dengan pemisah baris)");
      assert.ok(paras.some((x) => /^Received: \d\d-\d\d-\d{4}/.test(x)), "format tanggal dd-mm-yyyy");
      assert.ok(!paras.some((x) => /;$/.test(x) && /^Technology Education|^International Chinese/.test(x)), "keyword terakhir tanpa titik koma");
      assert.ok(paras.some((x) => /Correspondence Author: \S+@\S+/.test(x)), "baris Correspondence");
      assert.ok(paras.includes("To cite this article: " + c.cite), "To cite: " + paras.find((x) => x.startsWith("To cite")));
      const rels = await r.zip.file("word/_rels/document.xml.rels").async("string");
      assert.ok(rels.includes(`Target="${c.ed.doi}"`) && /Target="mailto:/.test(rels), "tautan DOI & mailto");
      const hx = async (h) => (await r.zip.file(`word/${h}.xml`).async("string")).replace(/<[^>]+>/g, "").replace(/&amp;/g, "&");
      assert.ok((await hx("header3")).includes(c.kop), "kop Vol./No./bulan tahun");
      assert.ok((await hx("header1")).includes(c.run) && (await hx("header2")).includes(c.run), "header berjalan penulis│judul: " + (await hx("header1")));
      assert.ok(/<w:drawing>[^]*?r:embed/.test(await r.zip.file("word/header3.xml").async("string")), "logo kop tetap ada");
      assert.ok(/<w:tblW w:w="0" w:type="auto"\/>/.test(doc.split("INTRODUCTION")[1] || ""), "tabel isi selebar isinya (autofit)");
      const bms = [...doc.matchAll(/w:bookmarkStart [^>]*w:name="([^"]+)"/g)].map((m) => m[1]);
      [...doc.matchAll(/w:anchor="([^"]+)"/g)].forEach((m) => assert.ok(bms.includes(m[1]), "tautan tanpa bookmark: " + m[1]));
      console.log(`✓ ${name}: ${rp.outline.map((o) => o.title.split(" ")[0] + "=" + o.items).join(" ")} | tautan ${rp.citations.links}`);
    } catch (e) { fail++; console.log(`✗ ${name}: ${e.message}`); }
  }
  try {
    const f = path.join(dir, "m.docx");
    const r = await G.generate({ source: fs.readFileSync(f), skeleton: sk, profile: E.presetFor("jepsi"), JSZip, base: "jepsi", meta: {}, manualSections: { ai: "We used no AI tools." } });
    assert.ok(Object.values(r.report.front).every((v) => v === "contoh"), "meta kosong harus memakai data contoh");
    const doc = (await r.zip.file("word/document.xml").async("string")).replace(/<[^>]+>/g, "");
    assert.ok(doc.includes("Amelia R. Hartono") && doc.includes("We used no AI tools."), "data contoh / isian manual tidak masuk");
    assert.deepStrictEqual(r.report.missing, ["AUTHOR CONTRIBUTION STATEMENT"]);
    const TM = global.TplMeta;
    const pp = TM.parsePeopleText("Ahmad Fauzi¹, Siti Rahma²*\n¹Universitas Negeri Makassar, Makassar, Indonesia\n²Kyoto University, Japan\nsiti.rahma@unm.ac.id");
    assert.deepStrictEqual(pp.authors.map((a) => [a.name, a.aff.join(",")]), [["Ahmad Fauzi", "1"], ["Siti Rahma", "2"]]);
    assert.strictEqual(pp.email, "siti.rahma@unm.ac.id");
    console.log("✓ data contoh, isian manual, dan pemisah penulis/instansi");
  } catch (e) { fail++; console.log("✗ data contoh / isian manual:", e.message); }
  process.exit(fail ? 1 : 0);
})();
