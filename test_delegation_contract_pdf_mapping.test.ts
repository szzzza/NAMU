import { PDFPage, PDFFont, rgb } from "pdf-lib";
import { renderPdfMappings } from "./src/utils/renderPdfMappings";
import { delegationContractMapping } from "./src/config/pdfMappings/delegationContractMapping";
import { warrantMapping } from "./src/config/pdfMappings/warrantMapping";
import { agencyConfirmationMapping } from "./src/config/pdfMappings/agencyConfirmationMapping";

const mockDrawText: any[] = [];
const mockDrawRectangle: any[] = [];

const mockPage = {
  drawText: (text: string, options: any) => {
    mockDrawText.push({ text, options });
  },
  drawRectangle: (options: any) => {
    mockDrawRectangle.push(options);
  }
} as any;

const mockFont = {
  widthOfTextAtSize: (text: string, size: number) => text.length * size * 0.5,
} as any;

const pages = [mockPage, mockPage];

const fieldValues = {
  gapRepresentative_erase1: true,
  gapRepresentative: "(대표: John)",
  gapName_withRep: "Gap Name",
  
  eulRepresentative: "Eul Rep",
  article1: "Article 1 Text",
  amountStr: "금 일만 (₩10,000)",
  payDateStr: "2023년 10월 1일",

  article14: ["Item 1", "Item 2\nLine 2"],

  contractYear: "2023",
  contractMonth: "10",
  contractDay: "01",

  gapName_sign_withRep: "Gap Name",
  gapRepresentative_sign: "John",
  
  gapAddress: "Long Address that exceeds 190 width ".repeat(10), // should trigger wrapOffsetY

  eulName_sign_withRep: "Eul Name",
  eulRepresentative_sign: "Eul Rep",
  
  eulAddress: "Short Address",

  missing_field: "",
  invalid_page_field: "Should fail page"
};

const mappings = [
  ...delegationContractMapping.fields,
  { id: "invalid", fieldKey: "invalid_page_field", pageIndex: 99, x: 0, y: 0, fontSize: 10, enabled: true },
  { id: "disabled", fieldKey: "gapName_withRep", pageIndex: 0, x: 0, y: 0, fontSize: 10, enabled: false }
];

const stats = renderPdfMappings(pages, mappings as any, fieldValues, mockFont);

console.log("Rendered Count:", stats.renderedCount);
console.log("Invalid Pages:", stats.invalidPages);
console.log("Mock drawText calls:", mockDrawText.length);
console.log("Mock drawRectangle calls:", mockDrawRectangle.length);

let success = true;

if (stats.renderedCount !== 17) {
    console.error("Expected 17 fields to be rendered, got", stats.renderedCount);
    success = false;
}
if (!stats.invalidPages.includes("invalid_page_field")) {
    console.error("Expected invalid_page_field to be caught");
    success = false;
}

// Verify serialization
try {
  JSON.stringify(delegationContractMapping);
} catch (e) {
  console.error("Mapping is not JSON serializable");
  success = false;
}

if (!success) {
    process.exit(1);
} else {
    console.log("All tests passed");
}
