import { PDFPage, PDFFont, rgb } from "pdf-lib";
import { renderPdfMappings } from "./src/utils/renderPdfMappings";
import { warrantMapping } from "./src/config/pdfMappings/warrantMapping";

const mockDrawText = [];
const mockPage = {
  drawText: (text, options) => {
    mockDrawText.push({ text, options });
  }
} as any;

const mockFont = {
  widthOfTextAtSize: (text, size) => text.length * size * 0.5,
} as any;

const pages = [mockPage];

const fieldValues = {
  imm_delegatorName1: "John Doe",
  imm_immigrationMatters: ["[ V ] Matter 1", "[ V ] Matter 2"],
  std_delegatedMatters: [
    { index: "1.", title: "Very long title that exceeds 19 characters surely", quantity: "1 통", usage: "Test" }
  ],
  std_delegatorAddress_multi: ["Line 1", "Line 2"],
  invalid_page_field: "Should skip"
};

const mappings = [
  ...warrantMapping.fields,
  { id: "invalid", fieldKey: "invalid_page_field", pageIndex: 99, x: 0, y: 0, fontSize: 10, enabled: true },
  { id: "disabled", fieldKey: "imm_delegatorName1", pageIndex: 0, x: 0, y: 0, fontSize: 10, enabled: false }
];

const stats = renderPdfMappings(pages, mappings as any, fieldValues, mockFont);

console.log("Rendered Count:", stats.renderedCount);
console.log("Invalid Pages:", stats.invalidPages);
console.log("Mock drawText calls:", mockDrawText.length);

let success = true;

// Basic verification
if (stats.renderedCount !== 4) {
    console.error("Expected 4 fields to be rendered, got", stats.renderedCount);
    success = false;
}

if (!stats.invalidPages.includes("invalid_page_field")) {
    console.error("Expected invalid_page_field to be caught");
    success = false;
}

if (!success) {
    process.exit(1);
} else {
    console.log("All tests passed");
}
