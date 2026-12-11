# JEPSI Manuscript Studio

An English, browser-based author workflow built on this repository's JEPSI formatter:

**Upload DOCX → apply JEPSI → edit and preview → download DOCX.**

Open `src/jepsi.html` over HTTP(S). This is a separate public author page. The Word add-in, its license gate, its task pane and its existing sample-data behavior are unchanged.

## How it works

1. `TplDocgen.analyze()` reads the uploaded DOCX's OOXML, metadata and sections.
2. The editor uses `TplEngine.presetFor("jepsi")` and `src/templates/jepsi.docx`, the same preset and skeleton used by the add-in. A cloned profile opts into appendix preservation.
3. Authors can edit title, authors, numbered affiliations, email, abstract, keywords, all manuscript sections and table cells. They can add additional text sections. Imported images and display equations remain protected objects in the editor.
4. Each edit regenerates a DOCX after a short debounce. The preview renders that generated DOCX with **docx-preview 0.4.1**, rather than styling the input as an imitation Word page. The download button is available only for the current generated revision with a title, author and abstract.
5. The DOCX is generated locally. The manuscript is not sent to OJS, GitHub, Microsoft or a conversion service. No API key, Word license, Office.js runtime or conversion server is required for this public page.

The original source file is not modified. Changes are held in this browser tab, so download your work before leaving. This tool prepares a manuscript; it does not submit or publish it in OJS.

## Empty content and publication details

The public page passes `placeholders: "empty"` to `TplDocgen.generate()`. Missing author information, dates and manuscript sections stay empty. Contribution roles and AI disclosures are never invented. The editor lists missing sections for the author to review.

Publication details are optional and blank unless entered. The skeleton's example issue line, unknown P-ISSN and stale document-property counts are removed from this author output. The "To cite" line is omitted until the user supplies the title, authors, year, volume, issue and pages. Explicit editorial details update the issue line. These changes do not alter `templates/jepsi.docx` itself.

`profile.layout.keepAppendix = true` preserves appendices after References. Other extra sections appear before References. The add-in's default appendix behavior remains unchanged.

## Preview and editing limits

This is a structured manuscript editor with an adjacent, automatically updated DOCX preview. It is not a complete Microsoft Word editor. Edit the content in the left panel, and inspect the generated result on the right. On small screens, switch between the two panels.

- The renderer uses HTML. Fonts, drawings, page fields and page breaks can differ from Word. The renderer does not calculate Word's automatic pagination. Check the downloaded document in Word before submission.
- Images and display equations imported by the existing engine are retained as DOCX objects; they cannot be redesigned in this editor. Images embedded in a text paragraph are separated into a figure block to avoid the original classifier dropping them.
- Rich table text, merged cells and table values are editable. Adding/removing table structure, inserting new images, tracked changes, footnotes/endnotes, complex nested tables, charts, SmartArt and OLE objects are not fully supported by the engine. Detected tracked changes, notes and embedded objects are flagged on import. Use Word for those features.
- Pasting into manuscript sections inserts plain text. This prevents external HTML/images from entering the editor. Basic bold, italic, superscript, subscript and paragraph styling are provided by native browser editing commands. Those commands preserve native undo where supported, but are deprecated browser APIs and need testing in any additional browsers you support.
- Only standard, unencrypted `.docx` files are accepted. Old `.doc` files must first be saved as `.docx` in Word. Compressed files are limited to 20 MB; expanded packages to 80 MB and 2,000 entries.

The preview is isolated in a script-free sandboxed frame with a restrictive content policy. Rendering HTML altChunks and comments is disabled. Runtime scripts, the renderer and the JEPSI skeleton are served from the same installation, without a CDN.

## Use from OJS

Export the static author tool into the theme directory:

```sh
node scripts/export-jepsi-author.js /path/to/jepsiTheme/manuscript
```

Point the journal's Template button to:

```text
/plugins/themes/jepsiTheme/manuscript/index.html?return=ENCODED_JOURNAL_URL
```

Use the full OJS installation prefix when OJS is installed in a subdirectory. The optional `return` URL is accepted only for HTTP(S) URLs on the same origin. The page otherwise links to the official JEPSI journal. Do not iframe this page into the OJS homepage; open it as a separate journal tool page.

The export contains only the runtime files for the author workflow. It does not include the Word add-in's UI, license runtime or unrelated journal skeletons. `source.json` records the source repository, commit and SHA-256 hashes. Serve the files over HTTP(S), not `file://`.

## Checks

```sh
node tests/author-workflow.test.js
node --check src/author-editor.js
node --check src/author-model.js
```

The tests use a synthetic manuscript built by `tests/author-fixture.js`, with two authors, numbered affiliations, a merged table, an image, a display equation, a reference/citation and an appendix. They verify import, editing/export, absence of fabricated metadata, relationship/bookmark integrity, preservation, legacy behavior and invalid inputs. They do not rely on private manuscripts or skipped external fixtures.

Browser checks use `tests/author-browser.py` with Python Playwright and Chromium. Set `CHROMIUM_CONFIG` to a JSON file containing `executablePath` and `args` for a custom browser, or use Playwright's installed Chromium. `AUTHOR_REVIEW_DIR` selects an output directory for synthetic DOCX files, screenshots and the JSON test report.

## Renderer provenance

- [docx-preview 0.4.1](https://www.npmjs.com/package/docx-preview/v/0.4.1), [upstream project](https://github.com/VolodymyrBaydalka/docxjs), Apache-2.0. License is included at `src/vendor/docx-preview-LICENSE`.
- Vendored distribution SHA-256: `c4a133c65a112799e35b143c572dfff9e923a3bf39b5fd3b07a06aa0f8f530c2`.
- Existing JSZip 3.10.1, MIT, retains its upstream license banner in `src/vendor/jszip.min.js`.

See upstream [renderer documentation](https://github.com/VolodymyrBaydalka/docxjs#readme) for pagination and HTML rendering limits.
