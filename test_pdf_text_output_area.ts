import { wrapText } from "./src/utils/pdfTextLayout";
import { validatePdfTemplateMapping } from "./src/services/pdfTemplateMappingService";
import { PdfTemplateMapping } from "./src/types/pdfMapping";

console.log("=== PDF TEXT OUTPUT AREA & WRAPPING TEST SUITE ===");

// 1. Mock Font measuring matching Korean (CJK) and English characters
const mockFont = {
  widthOfTextAtSize: (text: string, size: number) => {
    let width = 0;
    for (const char of text) {
      if (/[ㄱ-ㅎ|ㅏ-ㅣ|가-힣]/.test(char)) {
        width += size; // Korean/CJK characters typically take full width
      } else {
        width += size * 0.55; // English, numbers, and spaces are roughly half-width
      }
    }
    return width;
  }
};

// 2. Wrap text wrapping verification
function testWrapping() {
  console.log("\n[TEST] 1. Text Wrapping Behavior");
  const text = "서울특별시 종로구 테스트로 123 백야행정사사무소 HONG GILDONG";
  
  // Test case 1: autoWrap with maxWidth = 150
  const wrapped = wrapText(text, 150, 11, mockFont);
  console.log("Original text length:", text.length);
  console.log("Wrapped lines at width 150 pt:");
  wrapped.forEach((line, idx) => {
    const width = mockFont.widthOfTextAtSize(line, 11);
    console.log(`  Line ${idx + 1}: "${line}" (width: ${width.toFixed(1)} pt)`);
    if (width > 150) {
      throw new Error(`Line ${idx + 1} exceeds maxWidth! width is ${width}`);
    }
  });

  // Test case 2: Empty line preservation
  const multilineText = "첫번째 줄\n\n세번째 줄";
  const wrappedMultiline = wrapText(multilineText, 150, 11, mockFont);
  console.log("Wrapped Multi-line text with empty line:", JSON.stringify(wrappedMultiline));
  if (wrappedMultiline[1] !== "") {
    throw new Error("Empty line was not preserved!");
  }

  // Test case 3: Long word without spaces wrapping (character-based fallback)
  const longWord = "SUPEREXTRALONGWORDWITHOUTSPACESTHATEXCEEDSTHEMAXWIDTH";
  const wrappedLong = wrapText(longWord, 100, 11, mockFont);
  console.log("Wrapped long word:", JSON.stringify(wrappedLong));
  if (wrappedLong.length <= 1) {
    throw new Error("Long word without spaces should wrap!");
  }

  // Test case 4: autoWrap = false or maxWidth is undefined (should not wrap)
  const noWrap = wrapText(text, undefined, 11, mockFont);
  if (noWrap.length !== 1 || noWrap[0] !== text) {
    throw new Error("No wrapping should occur when maxWidth is undefined!");
  }
  console.log("✓ Wrapping tests passed.");
}

// 3. Available line calculation & overflow diagnostics
function getAvailableLines(maxHeight: number | undefined, fontSize: number, lineHeight: number): number {
  if (maxHeight === undefined || maxHeight <= 0) return Infinity;
  const val = Math.floor((maxHeight - fontSize) / lineHeight) + 1;
  return Math.max(0, val);
}

function testLineCalculationAndOverflow() {
  console.log("\n[TEST] 2. Line Calculation & Overflow Diagnostics");
  const text = "서울특별시 종로구 테스트로 123 백야행정사사무소 HONG GILDONG";
  const fontSize = 11;
  const lineHeight = 12;

  // Wrapped lines count with maxWidth = 150
  const wrapped = wrapText(text, 150, fontSize, mockFont);
  const requiredLines = wrapped.length;
  console.log(`Required lines for preview: ${requiredLines}`);

  // Test maxHeight = 30 (available lines check)
  const availableLines30 = getAvailableLines(30, fontSize, lineHeight);
  console.log(`Available lines at height 30: ${availableLines30}`);
  if (availableLines30 !== 2) {
    throw new Error(`Expected 2 available lines for height 30, got ${availableLines30}`);
  }
  
  const isOverflow30 = requiredLines > availableLines30;
  console.log(`Overflow active at height 30: ${isOverflow30}`);
  if (!isOverflow30) {
    throw new Error("Expected overflow warning at height 30!");
  }

  // Test maxHeight = 40 (increased height)
  const availableLines40 = getAvailableLines(40, fontSize, lineHeight);
  console.log(`Available lines at height 40: ${availableLines40}`);
  if (availableLines40 !== 3) {
    throw new Error(`Expected 3 available lines for height 40, got ${availableLines40}`);
  }

  const isOverflow40 = requiredLines > availableLines40;
  console.log(`Overflow active at height 40: ${isOverflow40}`);
  if (isOverflow40) {
    throw new Error("Expected NO overflow warning at height 40!");
  }

  console.log("✓ Line calculation & overflow diagnostics tests passed.");
}

// 4. Draft Save & Publishing Validation
function testValidation() {
  console.log("\n[TEST] 3. Validation Rules");

  const templateKey = "integrated_application";
  
  // Valid mapping skeleton
  const baseMapping = {
    templateKey,
    version: 1,
    fields: [
      {
        id: "field-1",
        fieldKey: "address",
        pageIndex: 0,
        x: 100,
        y: 200,
        fontSize: 11,
        enabled: true,
        maxWidth: 150,
        maxHeight: 40,
        lineHeight: 12,
        autoWrap: true,
        align: "left" as const
      }
    ]
  };

  // Test Case 1: Valid mapping
  let err = validatePdfTemplateMapping(baseMapping, templateKey);
  if (err !== null) {
    throw new Error(`Valid mapping was unexpectedly rejected: ${err}`);
  }

  // Test Case 2: Rejection of invalid maxWidth (<= 0)
  const invalidWidthMapping = JSON.parse(JSON.stringify(baseMapping));
  invalidWidthMapping.fields[0].maxWidth = 0;
  err = validatePdfTemplateMapping(invalidWidthMapping, templateKey);
  if (err === null) {
    throw new Error("Validation failed to reject maxWidth <= 0");
  }
  console.log("✓ Rejection of maxWidth <= 0 passed:", err);

  // Test Case 3: Rejection of invalid maxHeight (<= 0)
  const invalidHeightMapping = JSON.parse(JSON.stringify(baseMapping));
  invalidHeightMapping.fields[0].maxHeight = -10;
  err = validatePdfTemplateMapping(invalidHeightMapping, templateKey);
  if (err === null) {
    throw new Error("Validation failed to reject maxHeight <= 0");
  }
  console.log("✓ Rejection of maxHeight <= 0 passed:", err);

  // Test Case 4: Rejection of invalid lineHeight (<= 0)
  const invalidLineHeightMapping = JSON.parse(JSON.stringify(baseMapping));
  invalidLineHeightMapping.fields[0].lineHeight = 0;
  err = validatePdfTemplateMapping(invalidLineHeightMapping, templateKey);
  if (err === null) {
    throw new Error("Validation failed to reject lineHeight <= 0");
  }
  console.log("✓ Rejection of lineHeight <= 0 passed:", err);

  // Test Case 5: Rejection of NaN
  const nanMapping = JSON.parse(JSON.stringify(baseMapping));
  nanMapping.fields[0].maxWidth = NaN;
  err = validatePdfTemplateMapping(nanMapping, templateKey);
  if (err === null) {
    throw new Error("Validation failed to reject NaN");
  }
  console.log("✓ Rejection of NaN passed:", err);

  // Test Case 6: Rejection of Infinity
  const infinityMapping = JSON.parse(JSON.stringify(baseMapping));
  infinityMapping.fields[0].maxHeight = Infinity;
  err = validatePdfTemplateMapping(infinityMapping, templateKey);
  if (err === null) {
    throw new Error("Validation failed to reject Infinity");
  }
  console.log("✓ Rejection of Infinity passed:", err);

  // Test Case 7: Rejection of non-boolean autoWrap
  const nonBoolMapping = JSON.parse(JSON.stringify(baseMapping));
  nonBoolMapping.fields[0].autoWrap = "yes";
  err = validatePdfTemplateMapping(nonBoolMapping, templateKey);
  if (err === null) {
    throw new Error("Validation failed to reject non-boolean autoWrap");
  }
  console.log("✓ Rejection of non-boolean autoWrap passed:", err);

  // Test Case 8: Compatibility with optional/undefined fields
  const missingOptionalMapping = JSON.parse(JSON.stringify(baseMapping));
  delete missingOptionalMapping.fields[0].maxWidth;
  delete missingOptionalMapping.fields[0].maxHeight;
  delete missingOptionalMapping.fields[0].lineHeight;
  delete missingOptionalMapping.fields[0].autoWrap;
  err = validatePdfTemplateMapping(missingOptionalMapping, templateKey);
  if (err !== null) {
    throw new Error(`Optional undefined values should remain valid, but got: ${err}`);
  }
  console.log("✓ Optional fields validation passed.");
}

// Run tests
try {
  testWrapping();
  testLineCalculationAndOverflow();
  testValidation();
  console.log("\n=============================================");
  console.log("🎉 ALL TESTS COMPLETED SUCCESSFULLY! exit code 0");
  console.log("=============================================");
  process.exit(0);
} catch (error: any) {
  console.error("\n❌ TEST FAILED:", error.message || error);
  process.exit(1);
}
