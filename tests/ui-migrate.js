// node tests/ui-migrate.js — profil JE3S tersimpan dari v14.4 (menjorok 1,27 cm) diperbarui ke rev 2 (tanpa indentasi) saat panel dibuka
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, "../src");
const srv = http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(req.url.split("?")[0]));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { "Content-Type": { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }[path.extname(f)] || "application/octet-stream" });
  fs.createReadStream(f).pipe(res);
}).listen(0, async () => {
  const port = srv.address().port, browser = await chromium.launch(), page = await browser.newPage();
  await page.route(/appsforoffice|license\.js/, (r) => r.fulfill({ status: 200, body: "", contentType: "text/javascript" }));
  await page.addInitScript(() => { window.Office = { HostType: { Word: "Word" }, onReady(cb) { setTimeout(() => cb({ host: "Word" }), 20); }, context: { document: {} } }; });
  const url = `http://localhost:${port}/taskpane.html`;
  await page.goto(url); await page.waitForTimeout(1500);
  await page.evaluate(() => {
    const E = window.TplEngine, st = { profiles: {}, presetsAdded: E.PRESETS.map((p) => p.base) };
    E.PRESETS.forEach((pr) => { st.profiles[pr.name] = JSON.parse(JSON.stringify(pr)); });
    for (const p of Object.values(st.profiles)) if (p.base === "je3s") { p.body.firstIndentCm = 1.27; delete p.rev; }
    const c = JSON.parse(JSON.stringify(Object.values(st.profiles).find((p) => p.base === "je3s")));
    c.name = "JE3X"; c.custom = { id: "je3s-x", layout: "je3s" }; st.profiles.JE3X = c;
    st.active = c.name;
    localStorage.setItem("tplpaste.v1", JSON.stringify(st));
  });
  await page.reload(); await page.waitForTimeout(1500);
  const r = await page.evaluate(() => Object.values(JSON.parse(localStorage.getItem("tplpaste.v1")).profiles).filter((p) => p.base === "je3s").map((p) => [p.name, p.body.firstIndentCm, p.rev]));
  console.log(r);
  const ok = r.length >= 2 && r.every((x) => x[1] === 0 && x[2] === 2);
  console.log(ok ? "✓ migrasi JE3S rev 2" : "✗ migrasi gagal");
  await browser.close(); srv.close(); process.exit(ok ? 0 : 1);
});
