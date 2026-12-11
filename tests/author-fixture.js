// Synthetic manuscript. No private or published author data is used.
const JSZip = require("../src/vendor/jszip.min.js");
const w = "http://schemas.openxmlformats.org/wordprocessingml/2006/main";
const x = (t) => String(t).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
const run = (t, properties = "") => `<w:r>${properties ? "<w:rPr>"+properties+"</w:rPr>" : ""}<w:t xml:space="preserve">${x(t)}</w:t></w:r>`;
const p = (t, style) => `<w:p>${style ? '<w:pPr><w:pStyle w:val="'+style+'"/></w:pPr>' : ""}${run(t)}</w:p>`;
const cell = (text, properties = "") => `<w:tc><w:tcPr>${properties}</w:tcPr>${p(text)}</w:tc>`;
async function makeFixture(options = {}) {
  const zip = new JSZip();
  const figure = '<w:r><w:drawing><wp:inline><wp:extent cx="914400" cy="914400"/><wp:docPr id="1" name="Test figure"/><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/picture"><pic:pic><pic:nvPicPr><pic:cNvPr id="0" name="test.png"/><pic:cNvPicPr/></pic:nvPicPr><pic:blipFill><a:blip r:embed="rIdImage"/><a:stretch><a:fillRect/></a:stretch></pic:blipFill><pic:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="914400" cy="914400"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></pic:spPr></pic:pic></a:graphicData></a:graphic></wp:inline></w:drawing></w:r>';
  const body = [p("Learning and Wellbeing in School Communities", "Title"),
    `<w:p>${run("Alex Rivera")}${run("1*",'<w:vertAlign w:val="superscript"/>')}${run(", Sam Taylor")}${run("2",'<w:vertAlign w:val="superscript"/>')}</w:p>`,
    p("1 Department of Psychology, Example University, Indonesia"), p("2 School of Education, Example College, United Kingdom"), p("Corresponding email: alex@example.org"),
    p("ABSTRACT", "Heading1"), p("This synthetic manuscript examines how families and schools support student wellbeing. A small illustrative study compares two approaches and describes implications for teaching and community participation."), p("Keywords: learning; wellbeing; community"),
    p("INTRODUCTION", "Heading1"), p("Families and schools provide complementary support for student learning and social development. This synthetic paragraph contains a citation to Rivera (2024) and enough text to be classified as body text."),
    p("METHOD", "Heading1"), p("Research design", "Heading2"), p("We used a synthetic dataset to test the formatting workflow. No real participants or institutions were involved, and every value is included only to exercise the document conversion."),
    p("RESULTS AND DISCUSSION", "Heading1"), p("The findings in this example are deliberately fictional and are used solely to test document formatting, table preservation, image handling and equation export in the author workflow."), p("Table 1. Illustrative outcomes"),
    '<w:tbl><w:tblPr/><w:tblGrid><w:gridCol w:w="4500"/><w:gridCol w:w="4500"/></w:tblGrid><w:tr>'+cell("Outcome")+cell("Value")+'</w:tr><w:tr>'+cell("Wellbeing")+cell("42")+'</w:tr><w:tr>'+cell("Merged note",'<w:gridSpan w:val="2"/>')+'</w:tr></w:tbl>',
    `<w:p>${run("Image accompanying the results.")}${figure}</w:p>`, p("Figure 1. Synthetic image"),
    '<w:p><m:oMathPara><m:oMath><m:f><m:num><m:r><m:t>x</m:t></m:r></m:num><m:den><m:r><m:t>n</m:t></m:r></m:den></m:f></m:oMath></m:oMathPara>'+run("(1)")+'</w:p>',
    p("CONCLUSION", "Heading1"), p("This synthetic example demonstrates the structure of a JEPSI manuscript and provides a controlled fixture for testing formatting. It makes no claims about educational outcomes or real research participants."),
    ...(options.complete ? [p("AUTHOR CONTRIBUTION STATEMENT", "Heading1"), p("Alex Rivera: test design. Sam Taylor: test review."), p("AI DISCLOSURE STATEMENT", "Heading1"), p("This is synthetic test content, not a publication declaration.")] : []),
    p("REFERENCES", "Heading1"), p("Rivera, A. (2024). School communities and wellbeing. Journal of Learning, 12(2), 20–35. https://doi.org/10.0000/test.ref"),
    p("APPENDIX A", "Heading1"), p("This appendix must remain after the references in the generated manuscript."),
    '<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440"/></w:sectPr>',
  ].join("");
  zip.file("word/document.xml", `<?xml version="1.0"?><w:document xmlns:w="${w}" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:pic="http://schemas.openxmlformats.org/drawingml/2006/picture" xmlns:m="http://schemas.openxmlformats.org/officeDocument/2006/math"><w:body>${body}</w:body></w:document>`);
  zip.file("word/styles.xml", `<w:styles xmlns:w="${w}"><w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/></w:style><w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:pPr><w:outlineLvl w:val="0"/></w:pPr></w:style><w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style></w:styles>`);
  zip.file("word/_rels/document.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdImage" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/test.png"/><Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>');
  zip.file("word/media/test.png", "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aXioAAAAASUVORK5CYII=", { base64: true });
  zip.file("_rels/.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>');
  zip.file("[Content_Types].xml", '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="png" ContentType="image/png"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/></Types>');
  return zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
}
module.exports = { makeFixture };
if (require.main === module) makeFixture().then((bytes) => require("fs").writeFileSync(process.argv[2], bytes));
