// node tests/ui-layout.js [folder-screenshot]
// Uji tata letak panel di lebar panel Word yang sempit (320, 350, 400 px) untuk tiap menu.
// Butuh Playwright + Chromium (npx playwright install chromium).
const { chromium } = require("playwright");
const http = require("http"), fs = require("fs"), path = require("path");
const root = path.join(__dirname, "../src");
const check = fs.readFileSync(path.join(__dirname, "layout-check.js"), "utf8");
const shots = process.argv[2];
const srv = http.createServer((req, res) => {
  const f = path.join(root, decodeURIComponent(req.url.split("?")[0]));
  if (!f.startsWith(root) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { res.writeHead(404); return res.end(); }
  const ct = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css" }[path.extname(f)] || "application/octet-stream";
  res.writeHead(200, { "Content-Type": ct }); fs.createReadStream(f).pipe(res);
}).listen(0, async () => {
  const port = srv.address().port;
  const browser = await chromium.launch();
  let fail = 0;
  for (const w of [320, 350, 400]) {
    for (const h of [420, 720]) {
      const page = await browser.newPage({ viewport: { width: w, height: h } });
      await page.route(/appsforoffice|license\.js/, (r) => r.fulfill({ status: 200, body: "", contentType: "text/javascript" }));
      await page.goto(`http://127.0.0.1:${port}/taskpane.html`);
      await page.waitForTimeout(400);
      for (const [tab, setup] of [["paste", null], ["paste", "cursor"], ["gen", null], ["math", null], ["template", null]]) {
        await page.click(`.frail .tab[data-tab="${tab}"]`);
        if (tab === "paste") await page.click(`[data-mode="${setup === "cursor" ? "cursor" : "section"}"]`);
        await page.waitForTimeout(150);
        const probs = await page.evaluate(check);
        const name = `${w}x${h} ${tab}${setup ? "/" + setup : ""}`;
        if (probs.length) { fail++; console.log("GAGAL", name, "\n  - " + probs.join("\n  - ")); } else console.log("ok   ", name);
        if (shots && h === 720) { fs.mkdirSync(shots, { recursive: true }); await page.screenshot({ path: path.join(shots, `${tab}${setup ? "-" + setup : ""}-${w}.png`) }); }
      }
      await page.close();
    }
  }
  await browser.close(); srv.close();
  process.exit(fail ? 1 : 0);
});
