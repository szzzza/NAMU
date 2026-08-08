import { renderPdfMappings } from "./src/utils/renderPdfMappings";
import { residenceProviderMapping } from "./src/config/pdfMappings/residenceProviderMapping";

const mockDrawText: any[] = [];
const mockDrawRectangle: any[] = [];
const mockDrawLine: any[] = [];

const mockPage = {
  drawText: (text: string, options: any) => {
    mockDrawText.push({ text, options });
  },
  drawRectangle: (options: any) => {
    mockDrawRectangle.push(options);
  },
  drawLine: (options: any) => {
    mockDrawLine.push(options);
  }
} as any;

const mockFont = {
  widthOfTextAtSize: (text: string, size: number) => text.length * size * 0.5,
} as any;

const pages = [mockPage, mockPage];

const fieldValues = {
  foreignerName: "Foreigner Name",
  foreignerRegistrationNumber: "123456-1234567",
  name: "Provider Name",
  nationality: "USA",
  contact: "010-1234-5678",
  registrationNumber: "987654-3210987",
  
  gender_male: true,
  gender_female: false,

  relationshipText: "친척",

  ownershipType_self: false,
  ownershipType_rent: false,
  ownershipType_other: true,
  ownershipTypeOtherText: "Other Ownership",

  housingType_house: false,
  housingType_dormitory: false,
  housingType_lodging: false,
  housingType_other: true,
  housingTypeOtherText: "Other Housing",

  pDate_year: "2023",
  pDate_month: "10",
  pDate_day: "01",

  bDate_year: "2023",
  bDate_month: "10",
  bDate_day: "01",

  signature_name: "Provider Name",
  confirmation_name: "Provider Name", invalid_page_field: "test"
};

const mappings = [
  ...residenceProviderMapping.fields,
  { id: "invalid", fieldKey: "invalid_page_field", pageIndex: 99, x: 0, y: 0, fontSize: 10, enabled: true },
  { id: "disabled", fieldKey: "foreignerName", pageIndex: 0, x: 0, y: 0, fontSize: 10, enabled: false }
];

const stats = renderPdfMappings(pages, mappings as any, fieldValues, mockFont);

console.log("Rendered Count:", stats.renderedCount);
console.log("Invalid Pages:", stats.invalidPages);
console.log("Mock drawText calls:", mockDrawText.length);
console.log("Mock drawLine calls:", mockDrawLine.length);

let success = true;

// Expecting 21 text fields and 3 checkmarks (each checkmark renders 2 lines, but stat is incremented once per checkmark mapping).
// Wait, total fields matching truthy values:
// foreignerName (1)
// foreignerRegistrationNumber (1)
// name (1)
// nationality (1)
// contact (1)
// registrationNumber (1)
// gender_male (1 check)
// relationshipText (1)
// ownershipType_other (1 check)
// ownershipTypeOtherText (1)
// housingType_other (1 check)
// housingTypeOtherText (1)
// pDate (3)
// bDate (3)
// signature_name (1)
// confirmation_name (1)
// Total truthy = 1 + 1 + 1 + 1 + 1 + 1 + 1 + 1 + 1 + 1 + 1 + 1 + 3 + 3 + 1 + 1 = 20 fields.
if (stats.renderedCount !== 20) {
    console.error("Expected 20 fields to be rendered, got", stats.renderedCount);
    success = false;
}
if (!stats.invalidPages.includes("invalid_page_field")) {
    console.error("Expected invalid_page_field to be caught");
    success = false;
}

// Verify serialization
try {
  JSON.stringify(residenceProviderMapping);
} catch (e) {
  console.error("Mapping is not JSON serializable");
  success = false;
}

if (!success) {
    process.exit(1);
} else {
    console.log("All tests passed");
}
