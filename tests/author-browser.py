"""Real-browser checks for the public author workflow. See AUTHOR-TOOL.md."""
import asyncio
import functools
import http.server
import json
import os
import pathlib
import subprocess
import tempfile
import threading
import zipfile
from xml.etree import ElementTree as ET
from playwright.async_api import async_playwright

ROOT = pathlib.Path(__file__).resolve().parents[1]
OUT = pathlib.Path(os.environ.get("AUTHOR_REVIEW_DIR", tempfile.mkdtemp(prefix="jepsi-author-")))
OUT.mkdir(parents=True, exist_ok=True)
SOURCE = OUT / "source.docx"
subprocess.run(["node", str(ROOT / "tests/author-fixture.js"), str(SOURCE)], check=True)
NS = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}


class Handler(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass


server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), functools.partial(Handler, directory=str(ROOT / "src")))
threading.Thread(target=server.serve_forever, daemon=True).start()
BASE = f"http://127.0.0.1:{server.server_port}"
passed = []


def ok(name, condition=True):
    assert condition, name
    passed.append(name)
    print("PASS " + name, flush=True)


def docx_text(path):
    with zipfile.ZipFile(path) as z:
        root = ET.fromstring(z.read("word/document.xml"))
        return "\n".join("".join(p.itertext()) for p in root.findall(".//w:p", NS))


async def ready(page):
    await page.wait_for_function("document.querySelector('#generationStatus').textContent === 'Preview up to date'", timeout=45000)


async def save(page, name):
    async with page.expect_download() as event:
        await page.locator("#download").click()
    download = await event.value
    path = OUT / name
    await download.save_as(path)
    return path


async def main():
    options = {"headless": True}
    if os.environ.get("CHROMIUM_CONFIG"):
        config = json.loads(pathlib.Path(os.environ["CHROMIUM_CONFIG"]).read_text())
        config["executable_path"] = config.pop("executablePath")
        config["args"] = [a for a in config.get("args", []) if a not in ("--disable-web-security", "--allow-running-insecure-content")]
        options.update(config)
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(**options)
        context = await browser.new_context(viewport={"width": 1440, "height": 1000}, accept_downloads=True)
        page = await context.new_page()
        errors, outgoing = [], []
        page.on("pageerror", lambda e: errors.append(str(e)))
        page.on("request", lambda r: outgoing.append({"url": r.url, "method": r.method}) if r.url.startswith("http") and (not r.url.startswith(BASE + "/") or r.method != "GET") else None)
        await page.goto(BASE + "/jepsi.html?return=" + BASE + "/index.php/JEPSI")
        ok("English upload page without Office.js", await page.locator("html").get_attribute("lang") == "en" and await page.locator("#chooseFile").is_visible() and await page.evaluate("typeof Office === 'undefined'"))
        ok("Journal return link stays on its installation", await page.locator("#backLink").get_attribute("href") == BASE + "/index.php/JEPSI")
        await page.screenshot(path=str(OUT / "upload-desktop.png"))
        await page.locator("#fileInput").set_input_files(str(SOURCE))
        await ready(page)
        ok("Upload automatically generates a real DOCX preview", await page.frame_locator("#previewFrame").locator("body").inner_text() and await page.locator("#workspace").is_visible())
        ok("Missing declarations are listed without example prose", await page.locator("#reviewSummary").inner_text() == "2 items need your attention" and "generative AI tools solely" not in await page.frame_locator("#previewFrame").locator("body").inner_text())
        ok("Only scripts local to the installation are loaded", not outgoing)
        ok("Preview runs in a script-free sandbox", await page.locator("#previewFrame").get_attribute("sandbox") == "allow-same-origin")
        await page.screenshot(path=str(OUT / "editor-desktop.png"), full_page=True)
        await page.locator("[data-field='title']").fill("Edited title <script>alert('test')</script>")
        ok("Download is disabled while changes are pending", await page.locator("#download").is_disabled())
        await ready(page)
        await page.locator("#sectionSelect").select_option("intro")
        intro = "This edited introduction must reach the final Word file. We updated the discussion of family support and learning, while preserving the academic meaning of this synthetic manuscript and its references."
        await page.locator(".rich-editor").fill(intro)
        await page.locator(".rich-editor").press("End")
        await page.locator(".rich-editor").press("Enter")
        await page.locator(".rich-editor").press_sequentially("A newly added paragraph stays in the introduction.")
        await ready(page)
        await page.locator(".rich-editor").evaluate("""el => { const n=el.querySelector('p')?.firstChild || el.firstChild; const r=document.createRange();r.setStart(n,0);r.setEnd(n,4);const s=window.getSelection();s.removeAllRanges();s.addRange(r); }""")
        await page.locator("[data-command='bold']").click()
        ok("Bold toolbar edits actual manuscript content", await page.locator(".rich-editor b,.rich-editor strong").count() > 0)
        await page.locator("[data-command='undo']").click()
        ok("Native undo reverses a formatting edit", await page.locator(".rich-editor b,.rich-editor strong").count() == 0)
        await page.locator(".rich-editor").evaluate("""el => { const n=el.lastElementChild || el;const r=document.createRange();r.selectNodeContents(n);const s=window.getSelection();s.removeAllRanges();s.addRange(r); }""")
        await page.locator("#paragraphStyle").select_option("h2")
        ok("Paragraph style control restores selection and edits heading", await page.locator(".rich-editor h2").count() > 0)
        await ready(page)
        await page.locator("#sectionSelect").select_option("rd")
        ok("Imported image and equation remain protected objects", await page.locator(".preserved-object").count() == 2 and await page.locator(".preserved-object img").count() == 1)
        await page.locator(".rich-editor table tr").nth(1).locator("td").nth(1).locator("p").fill("99")
        await ready(page)
        await page.locator("#sectionSelect").select_option("abstract")
        await page.locator(".rich-editor").fill("This revised abstract is the final author-edited summary of the synthetic manuscript. It must appear in both the preview and the downloaded Word document.")
        await page.locator("[data-field='keywords']").fill("education; community; revised")
        await ready(page)
        for key, text in [("contrib", "Alex Rivera: methodology. Sam Taylor: review."), ("ai", "The authors entered this declaration themselves.")]:
            await page.locator("#sectionSelect").select_option(key)
            await page.locator(".rich-editor").fill(text)
        await ready(page)
        await page.locator("#addSection").click()
        await page.locator("#sectionTitle").fill("Funding")
        await page.locator("#sectionForm button[type='submit']").click()
        ok("Additional section starts empty", await page.locator(".rich-editor").inner_text() == "")
        await page.locator(".rich-editor").fill("Synthetic test funding statement.")
        await ready(page)
        await page.locator("#sectionSelect").select_option("intro")
        ok("Section switching retains edits", intro in await page.locator(".rich-editor").inner_text() and "newly added paragraph" in await page.locator(".rich-editor").inner_text())
        await page.screenshot(path=str(OUT / "editing-desktop.png"), full_page=True)
        path = await save(page, "edited.docx")
        text = docx_text(path)
        ok("Downloaded DOCX contains every latest edit", all(s in text for s in ["Edited title <script>", intro, "newly added paragraph", "99", "revised abstract", "authors entered", "Synthetic test funding"]))
        ok("No stale text or sample author data in download", "Families and schools provide complementary" not in text and "Amelia" not in text)
        with zipfile.ZipFile(path) as z:
            for name in z.namelist():
                if name.endswith(".xml") or name.endswith(".rels"):
                    ET.fromstring(z.read(name))
            ok("Export is valid OOXML with preserved media and equation", "word/media/tp_1.png" in z.namelist() and b"<m:f>" in z.read("word/document.xml"))
        ok("Added section and appendix keep their intended order", text.index("FUNDING") < text.index("REFERENCES") < text.index("APPENDIX A"))
        ok("No script execution from manuscript text", await page.evaluate("typeof window.__jepsiInjected === 'undefined'") and not errors)
        await page.locator("#sectionSelect").select_option("metadata")
        await page.locator("[data-field='title']").fill("")
        await ready(page)
        await page.locator("#reviewPanel summary").click()
        ok("Required title cannot be replaced by fabricated data", await page.locator("#download").is_disabled() and "Article title" in await page.locator("#reviewContent").inner_text())
        await page.evaluate("""() => { const original=JepsiAuthorModel.generate; window.__originalGenerate=original; JepsiAuthorModel.generate=async (...args)=>{await new Promise(r=>setTimeout(r,400));return original(...args);}; }""")
        await page.locator("[data-field='title']").fill("Latest title after rapid typing")
        await page.wait_for_function("document.querySelector('#generationStatus').textContent.includes('Updating')")
        await page.locator("[data-field='title']").fill("Newest revision wins")
        await ready(page)
        await page.evaluate("() => { JepsiAuthorModel.generate=window.__originalGenerate; }")
        path = await save(page,"rapid-edit.docx")
        ok("Edits during an in-flight conversion export the newest revision", "Newest revision wins" in docx_text(path) and "Latest title after" not in docx_text(path))
        await page.evaluate("""() => { window.__originalRenderer=docx.renderAsync;docx.renderAsync=async()=>{throw new Error('Simulated renderer failure');}; }""")
        await page.locator("#refreshPreview").click()
        await page.wait_for_function("document.querySelector('#generationStatus').textContent.includes('Preview unavailable')")
        ok("Renderer failure still permits the valid DOCX download", not await page.locator("#download").is_disabled())
        path = await save(page,"preview-unavailable.docx")
        ok("Renderer failure download contains the latest edits", "Newest revision wins" in docx_text(path))
        await page.evaluate("() => { docx.renderAsync=window.__originalRenderer; }")
        await page.locator("#refreshPreview").click()
        await ready(page)
        await page.locator("#fileInput").set_input_files({"name":"old.doc","mimeType":"application/msword","buffer":b"not a docx"})
        ok("Old .doc file is rejected in English without losing work", "Choose a .docx" in await page.locator("#error").inner_text() and await page.locator("#workspace").is_visible())
        await page.locator("#fileInput").set_input_files({"name":"broken.docx","mimeType":"application/octet-stream","buffer":b"broken"})
        await page.wait_for_function("document.querySelector('#error').textContent.includes('valid, unencrypted')")
        ok("Corrupt DOCX is rejected without replacing the current manuscript", await page.locator("[data-field='title']").input_value() == "Newest revision wins")
        await page.locator("#fileInput").set_input_files(str(SOURCE))
        await ready(page)
        ok("Replacing a manuscript resets the previous document edits", await page.locator("[data-field='title']").input_value() == "Learning and Wellbeing in School Communities")
        for width in [1280, 1024, 768, 760, 390, 320]:
            await page.set_viewport_size({"width":width,"height":900})
            ok(f"No page overflow at {width}px", not await page.evaluate("document.documentElement.scrollWidth > window.innerWidth"))
        await page.set_viewport_size({"width":390,"height":844})
        await page.locator("#showPreview").click()
        ok("Mobile preview toggle works", await page.locator(".preview-panel").is_visible() and not await page.locator(".editor-panel").is_visible())
        await page.screenshot(path=str(OUT / "preview-mobile.png"), full_page=True)
        await page.locator("#showEditor").click()
        await page.locator("#sectionSelect").select_option("rd")
        ok("Mobile editing retains table and protected objects", await page.locator(".rich-editor table").is_visible() and await page.locator(".preserved-object").count() == 2)
        await page.screenshot(path=str(OUT / "editor-mobile.png"), full_page=True)
        ok("No uncaught browser errors or external manuscript requests", not errors and not outgoing)
        await context.close()
        await browser.close()
    (OUT / "browser-result.json").write_text(json.dumps({"passed":passed,"count":len(passed),"errors":errors,"externalRequests":outgoing},indent=2))
    print(f"{len(passed)} browser checks passed. Output: {OUT}")


try:
    asyncio.run(main())
finally:
    server.shutdown()
