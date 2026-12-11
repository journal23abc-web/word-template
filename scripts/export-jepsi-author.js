#!/usr/bin/env node
// Export just the public author tool for an OJS theme or another static host.
// node scripts/export-jepsi-author.js /absolute/path/to/manuscript
const fs = require("node:fs"), path = require("node:path"), crypto = require("node:crypto"), cp = require("node:child_process");
const root = path.resolve(__dirname,".."), out = process.argv[2];
if (!out) { console.error("Usage: node scripts/export-jepsi-author.js OUTPUT_DIRECTORY"); process.exit(1); }
const target = path.resolve(out);
if (target === root || target === path.join(root,"src")) throw new Error("Choose a separate output directory.");
const files = ["author-editor.css","author-fonts.css","author-editor.js","author-model.js","author-context.js","engine.js","docgen.js","meta.js","math.js","vendor/jszip.min.js","vendor/docx-preview-0.4.1.min.js","vendor/docx-preview-LICENSE","templates/jepsi.docx","images/jepsi-favicon.png",...fs.readdirSync(path.join(root,"src/fonts")).sort().map((f) => "fonts/"+f)];
fs.mkdirSync(target,{recursive:true});
const manifest = {};
for (const [src,dest] of [["jepsi.html","index.html"],...files.map((f) => [f,f])]) {
  const bytes = fs.readFileSync(path.join(root,"src",src));
  fs.mkdirSync(path.dirname(path.join(target,dest)),{recursive:true}); fs.writeFileSync(path.join(target,dest),bytes);
  manifest[dest] = crypto.createHash("sha256").update(bytes).digest("hex");
}
fs.copyFileSync(path.join(root,"AUTHOR-TOOL.md"),path.join(target,"README.md"));
let commit = "uncommitted";
try { commit = cp.execFileSync("git",["rev-parse","HEAD"],{cwd:root,encoding:"utf8"}).trim(); } catch (_) { /* exported source without Git */ }
fs.writeFileSync(path.join(target,"source.json"),JSON.stringify({repository:"https://github.com/journal23abc-web/word-template",commit,files:manifest},null,2)+"\n");
console.log(`Exported ${Object.keys(manifest).length} runtime files to ${target}`);
