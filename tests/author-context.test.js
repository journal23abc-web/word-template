// Journal identity and submission routing: node tests/author-context.test.js
const assert = require("node:assert/strict"), fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto");
const C = require("../src/author-context.js");
const page = "https://example.org/ojs/plugins/themes/jepsiTheme/manuscript/index.html";
const home = "https://example.org/ojs/index.php/JEPSI";
let passed = 0;
function test(name, fn) { fn(); passed++; console.log("PASS " + name); }
test("Journal identity and a canonical submission URL follow the OJS installation", () => {
  const brand = { name:"JEPSI & Research",acronym:"JEPSI",icon:"https://example.org/ojs/public/journals/5/favicon_en_US.png",heroImage:"https://example.org/ojs/public/journals/5/homepage.jpg",font:"inter",colors:{button:"#123456",background:"#abc"} };
  const q = new URLSearchParams({return:home,brand:JSON.stringify(brand)});
  const c = C.resolve(q,page);
  assert.equal(c.journalUrl,home); assert.equal(c.submitUrl,home+"/about/submissions");
  assert.equal(c.name,brand.name); assert.equal(c.icon,brand.icon); assert.equal(c.heroImage,brand.heroImage); assert.equal(c.font,"inter");
  assert.equal(c.colors.button,"#123456"); assert.equal(c.colors.background,"#abc");
});
test("Default standalone page uses the JEPSI favicon and the journal typeface", () => {
  const c = C.resolve("",page);
  assert.equal(c.journalUrl,C.DEFAULT_JOURNAL); assert.equal(c.submitUrl,C.DEFAULT_JOURNAL+"/about/submissions");
  assert.equal(c.font,"jakarta"); assert.equal(c.icon,"images/jepsi-favicon.png"); assert.equal(c.colors.button,"#4e4f86");
});
test("Foreign redirects, credentials, script URLs and editor return loops are rejected", () => {
  for (const value of ["https://evil.example/journal","javascript:alert(1)","https://user:password@example.org/journal",page]) {
    const c=C.resolve(new URLSearchParams({return:value}),page);assert.equal(c.journalUrl,C.DEFAULT_JOURNAL);
  }
});
test("Untrusted font names, CSS values and external assets cannot become styles or requests", () => {
  const q=new URLSearchParams({return:home,brand:JSON.stringify({font:"constructor",colors:{button:"url(https://evil.example/a)",deep:"red;display:none"},icon:"https://evil.example/logo.png",heroImage:"javascript:alert(1)",name:'<img src=x onerror=alert(1)>'})});
  const c=C.resolve(q,page);assert.equal(c.font,"jakarta");assert.equal(c.colors.button,C.COLORS.button);assert.equal(c.colors.deep,C.COLORS.deep);assert.equal(c.icon,"");assert.equal(c.heroImage,"");
  assert.equal(c.name,'<img src=x onerror=alert(1)>'); // rendered with textContent
});
test("An explicitly empty journal favicon uses journal initials", () => {
  assert.equal(C.resolve(new URLSearchParams({return:home,brand:'{"icon":""}'}),page).icon,"");
});
test("A configured journal photo can use HTTPS hosting without changing the submission route", () => {
  const c=C.resolve(new URLSearchParams({return:home,brand:JSON.stringify({heroImage:"https://blogger.googleusercontent.com/image/Journal%20Photo.png"})}),page);
  assert.equal(c.heroImage,"https://blogger.googleusercontent.com/image/Journal%20Photo.png");assert.equal(c.submitUrl,home+"/about/submissions");
});
test("Malformed or oversized branding falls back without breaking the workflow", () => {
  for (const value of ["{bad", "[]", "null", "x".repeat(5000)]) assert.equal(C.resolve(new URLSearchParams({return:home,brand:value}),page).name,C.DEFAULT_NAME);
});
test("Current, archive and submission routes preserve subdirectories and OJS query routing", () => {
  assert.equal(C.journalRoute(home+"/index","issue/current"),home+"/issue/current");
  assert.equal(C.journalRoute(home+"/","issue/archive"),home+"/issue/archive");
  const u=new URL(C.journalRoute("https://example.org/ojs/index.php?journal=JEPSI&page=index","about/submissions"));
  assert.equal(u.pathname,"/ojs/index.php");assert.equal(u.searchParams.get("journal"),"JEPSI");assert.equal(u.searchParams.get("page"),"about");assert.equal(u.searchParams.get("op"),"submissions");
});
test("Every bundled font matches its recorded upstream bytes and has a license", () => {
  const root=path.join(__dirname,"../src"), manifest=JSON.parse(fs.readFileSync(path.join(root,"fonts/sources.json"),"utf8"));
  for (const a of manifest.assets) assert.equal(crypto.createHash("sha256").update(fs.readFileSync(path.join(root,a.file))).digest("hex"),a.sha256);
  for (const family of ["inter","plus-jakarta-sans"]) assert.match(fs.readFileSync(path.join(root,`fonts/${family}-OFL.txt`),"utf8"),/SIL OPEN FONT LICENSE/i);
});
console.log(`${passed} context checks passed.`);
