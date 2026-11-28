// node tests/docgen-test.js <dir berisi naskah uji>  — uji Templating (TplDocgen) untuk JEPSI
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
