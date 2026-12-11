// Self-contained: node tests/author-workflow.test.js
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path");
const JSZip = require("../src/vendor/jszip.min.js"), E = require("../src/engine.js"), D = require("../src/docgen.js"), M = require("../src/author-model.js");
const { makeFixture } = require("./author-fixture.js");
const sk = fs.readFileSync(path.join(__dirname, "../src/templates/jepsi.docx"));
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log("PASS " + name); }
const text = (xml) => xml.replace(/<[^>]+>/g, "").replace(/&amp;/g, "&");
(async () => {
  const bytes = await makeFixture();
  const zip = await M.inspectSource(bytes, JSZip);
  const checked = await D.analyze({ source: zip, profile: M.profile(), JSZip });
  const model = M.create(checked);
  await test("Import actual title, numbered affiliations, abstract and sections", async () => {
    assert.equal(model.meta.title, "Learning and Wellbeing in School Communities");
    assert.deepEqual(model.meta.authors.map((a) => [a.name,a.aff]), [["Alex Rivera",[1]],["Sam Taylor",[2]]]);
    assert.equal(model.meta.email, "alex@example.org");
    assert.equal(model.meta.keywords.length, 3);
    assert.ok(model.meta.abstract.length);
    assert.ok(model.sections.intro.length);
    assert.deepEqual(M.missing(model).map((m) => m.key), ["contrib","ai"]);
  });
  let result;
  await test("Apply JEPSI without mutating source/model or its default preset", async () => {
    const before = JSON.stringify(model), original = await zip.file("word/document.xml").async("string");
    result = await M.generate(checked.analysis, model, sk, JSZip);
    assert.equal(JSON.stringify(model), before);
    assert.equal(await zip.file("word/document.xml").async("string"), original);
    assert.equal(E.presetFor("jepsi").layout.keepAppendix, undefined);
    assert.equal(result.report.tables,1); assert.equal(result.report.figures,1); assert.equal(result.report.equations,1); assert.equal(result.report.references,1);
  });
  await test("Empty declarations and publication metadata never use sample data", async () => {
    const doc = await result.zip.file("word/document.xml").async("string");
    assert.ok(!/Amelia|Daniel K|Nur Aisyah|generative AI tools solely|All authors have read|2026\)\./.test(text(doc)));
    assert.equal(result.report.meta.history.accepted, ""); assert.equal(result.report.meta.editorial.doi, "");
    assert.ok(!/\{\{[A-Z]+\}\}/.test(doc));
    for (const name of Object.keys(result.zip.files).filter((n) => /word\/header/.test(n))) {
      const header = text(await result.zip.file(name).async("string"));
      assert.ok(!/Vol\.\s*2|P-ISSN/.test(header),header);
    }
    const empty = D.resolveMeta({}, { placeholders: "empty" });
    assert.deepEqual(empty.authors,[]); assert.equal(empty.title,""); assert.equal(empty.abstract.length,0);
  });
  await test("Preserve media, Word equation, rich/merged table, reference links and appendix", async () => {
    const doc = await result.zip.file("word/document.xml").async("string");
    const rel = await result.zip.file("word/_rels/document.xml.rels").async("string");
    const ids = new Set([...rel.matchAll(/\bId="([^"]+)"/g)].map((m) => m[1]));
    for (const m of doc.matchAll(/\br:(?:id|embed|link)="([^"]+)"/g)) assert.ok(ids.has(m[1]),"Unresolved relationship "+m[1]);
    assert.ok(result.zip.file("word/media/tp_1.png"));
    assert.ok(/<m:f>/.test(doc)); assert.ok(/<w:gridSpan w:val="2"/.test(doc));
    assert.ok(text(doc).indexOf("APPENDIX A") > text(doc).indexOf("REFERENCES"));
    assert.ok(result.report.citations.links > 0);
    const names = [...doc.matchAll(/<w:bookmarkStart[^>]*w:name="([^"]+)"/g)].map((m) => m[1]);
    assert.equal(new Set(names).size,names.length);
    for (const m of doc.matchAll(/\bw:anchor="([^"]+)"/g)) assert.ok(names.includes(m[1]));
  });
  await test("All edited content and editorial values reach the next DOCX", async () => {
    model.meta.title = "Revised research manuscript title";
    model.meta.abstract = [[{text:"Edited abstract for the final document."}]];
    model.meta.editorial = { year:"2028",volume:"4",number:"1",pages:"1–12",doi:"10.66314/jepsi.test" };
    model.sections.intro = [{kind:"p",tag:"p",html:true,runs:[{text:"This edited introduction must appear in the generated DOCX and replaces the original introduction content completely. It retains the intended meaning of this synthetic test and contains sufficient body text."}]}];
    const table = model.sections.rd.find((b) => b.kind === "table"); table.rich[1][1].paras = [[{text:"99",b:true}]]; table.rows[1][1] = "99";
    model.sections.ai = D.textToBlocks("The authors confirm their own AI disclosure statement here.");
    model.sections.contrib = D.textToBlocks("Alex Rivera: methodology. Sam Taylor: review.");
    model.extras.push({title:"FUNDING",blocks:D.textToBlocks("Synthetic test funding statement.")});
    const edited = await M.generate(checked.analysis,model,sk,JSZip);
    const doc = await edited.zip.file("word/document.xml").async("string"), t = text(doc);
    [model.meta.title,"Edited abstract","This edited introduction","99","authors confirm","Synthetic test funding"].forEach((v) => assert.ok(t.includes(v),v));
    assert.ok(!t.includes("Families and schools provide"));
    assert.equal(edited.report.meta.editorial.doi,"https://doi.org/10.66314/jepsi.test");
    const header = text(await edited.zip.file("word/header3.xml").async("string")); assert.ok(header.includes("Vol. 4 No. 1 (2028)"));
    assert.equal(M.missing(model).length,0);
  });
  await test("Legacy Word add-in still uses its existing sample behavior", async () => {
    assert.equal(D.resolveMeta({}, {base:"jepsi"}).authors[0].name,"Amelia R. Hartono");
    const legacy = await D.generate({source:bytes,skeleton:sk,profile:E.presetFor("jepsi"),JSZip,base:"jepsi",meta:{}});
    assert.ok(text(await legacy.zip.file("word/document.xml").async("string")).includes("generative AI tools solely"));
    assert.deepEqual(legacy.report.missing,["AUTHOR CONTRIBUTION STATEMENT","AI DISCLOSURE STATEMENT"]);
  });
  await test("Reject invalid/oversized/macro files and unsafe links", async () => {
    await assert.rejects(M.inspectSource(Buffer.from("not a docx"),JSZip),/valid, unencrypted/);
    await assert.rejects(M.inspectSource(new Uint8Array(M.MAX_FILE_BYTES+1),JSZip),/20 MB/);
    const bad = new JSZip(); bad.file("word/document.xml","<x/>"); bad.file("[Content_Types].xml","macroEnabled");
    await assert.rejects(M.inspectSource(await bad.generateAsync({type:"nodebuffer"}),JSZip),/standard .docx/);
    assert.equal(M.safeLink("javascript:alert(1)"),""); assert.equal(M.safeLink("data:text/html,hi"),"");
    assert.equal(M.fileName("bad/name.docx"),"bad_name_JEPSI.docx");
  });
  console.log(`${passed} tests passed.`);
})().catch((e) => { console.error(e); process.exitCode = 1; });
