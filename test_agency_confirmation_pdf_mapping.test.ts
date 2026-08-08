import { PDFPage, PDFFont, rgb } from "pdf-lib";
import { renderPdfMappings } from "./src/utils/renderPdfMappings";
import { agencyConfirmationMapping } from "./src/config/pdfMappings/agencyConfirmationMapping";

const mockDrawText: any[] = [];
const mockPage = {
  drawText: (text: string, options: any) => {
    mockDrawText.push({ text, options });
  }
} as any;

const mockFont = {
  widthOfTextAtSize: (text: string, size: number) => text.length * size * 0.5,
} as any;

const pages = [mockPage];

const fieldValues = {
  foreignerName: "Test Name",
  foreignerBirthDate: "1990-01-01",
  foreignerPassportNo: "M1234567",
  foreignerAlienRegNo: "900101-5123456",
  foreignerPhone: "010-1234-5678",
  foreignerVisaStatus: "E-7",
  tasksStr: "Task 1, Task 2",
  missing_field: "Should skip",
  invalid_page_field: "Should fail page"
};

const mappings = [
  ...agencyConfirmationMapping.fields,
  { id: "invalid", fieldKey: "invalid_page_field", pageIndex: 99, x: 0, y: 0, fontSize: 10, enabled: true },
  { id: "disabled", fieldKey: "foreignerName", pageIndex: 0, x: 0, y: 0, fontSize: 10, enabled: false }
];

const stats = renderPdfMappings(pages, mappings as any, fieldValues, mockFont);

console.log("Rendered Count:", stats.renderedCount);
console.log("Invalid Pages:", stats.invalidPages);
console.log("Mock drawText calls:", mockDrawText.length);

let success = true;

if (stats.renderedCount !== 7) {
    console.error("Expected 7 fields to be rendered, got", stats.renderedCount);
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
