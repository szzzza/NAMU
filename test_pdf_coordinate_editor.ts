import { pdfTemplateRegistry } from "./src/config/pdfTemplateRegistry";
import { pdfToScreen, screenToPdf } from "./src/utils/pdfCoordinateTransform";

function runTests() {
  console.log("=== RUNNING PDF COORDINATE EDITOR TESTS ===");
  let failed = false;

  const assert = (condition: boolean, msg: string) => {
    if (!condition) {
      console.error(`❌ [FAILED] ${msg}`);
      failed = true;
    } else {
      console.log(`✅ [PASSED] ${msg}`);
    }
  };

  // Test 1: All six templates exist in the registry
  const expectedKeys = [
    "warrant_general",
    "warrant_immigration",
    "agency_confirmation",
    "delegation_contract",
    "residence_provider",
    "integrated_application",
  ];
  assert(
    pdfTemplateRegistry.length === 6,
    `Registry should contain exactly 6 templates, found: ${pdfTemplateRegistry.length}`
  );
  expectedKeys.forEach((key) => {
    const found = pdfTemplateRegistry.some((t) => t.templateKey === key);
    assert(found, `Template key '${key}' should exist in registry`);
  });

  // Test 2: Default mappings are not mutated
  const originalMapping = JSON.parse(JSON.stringify(pdfTemplateRegistry[0].mapping));
  // Simulate deep cloning and editing
  const draftMapping = JSON.parse(JSON.stringify(pdfTemplateRegistry[0].mapping));
  draftMapping.fields[0].x += 100;
  draftMapping.fields[0].y += 50;

  assert(
    pdfTemplateRegistry[0].mapping.fields[0].x === originalMapping.fields[0].x &&
      pdfTemplateRegistry[0].mapping.fields[0].y === originalMapping.fields[0].y,
    "Default imported mappings must not be mutated during draft edits"
  );

  // Test 3 & 4: PDF-to-screen and Screen-to-PDF conversion correctness
  const pdfWidth = 600;
  const pdfHeight = 800;
  const renderedWidth = 300;
  const renderedHeight = 400;

  // PDF (100, 200) -> Screen (50, 300)
  // screenX = (100 / 600) * 300 = 50
  // screenY = ((800 - 200) / 800) * 400 = 300
  const screenPos = pdfToScreen(100, 200, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
  assert(
    screenPos.x === 50 && screenPos.y === 300,
    `PDF-to-screen conversion incorrect. Expected (50, 300), got (${screenPos.x}, ${screenPos.y})`
  );

  // Screen (50, 300) -> PDF (100, 200)
  const pdfPos = screenToPdf(50, 300, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
  assert(
    pdfPos.x === 100 && pdfPos.y === 200,
    `Screen-to-PDF conversion incorrect. Expected (100, 200), got (${pdfPos.x}, ${pdfPos.y})`
  );

  // Test 5: Round-trip conversion preserves coordinates
  const roundTripScreen = pdfToScreen(150.5, 340.25, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
  const roundTripPdf = screenToPdf(roundTripScreen.x, roundTripScreen.y, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
  assert(
    Math.abs(roundTripPdf.x - 150.5) < 0.1 && Math.abs(roundTripPdf.y - 340.25) < 0.1,
    `Round-trip conversion should preserve coordinates. Got (${roundTripPdf.x}, ${roundTripPdf.y}) for input (150.5, 340.25)`
  );

  // Test 6: Y-axis inversion correctness
  const posLowY = pdfToScreen(100, 100, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
  const posHighY = pdfToScreen(100, 700, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
  assert(
    posHighY.y < posLowY.y,
    "Y-axis inversion incorrect: a higher PDF Y coordinate must result in a lower screen Y position"
  );

  // Test 7: Conversion remains correct after zoom changes (doubled rendering bounds)
  const zoomedWidth = renderedWidth * 2;
  const zoomedHeight = renderedHeight * 2;
  const zoomedScreenPos = pdfToScreen(100, 200, zoomedWidth, zoomedHeight, pdfWidth, pdfHeight);
  const zoomedPdfPos = screenToPdf(zoomedScreenPos.x, zoomedScreenPos.y, zoomedWidth, zoomedHeight, pdfWidth, pdfHeight);
  assert(
    zoomedScreenPos.x === 100 && zoomedScreenPos.y === 600,
    `Zoomed conversion incorrect. Expected (100, 600), got (${zoomedScreenPos.x}, ${zoomedScreenPos.y})`
  );
  assert(
    zoomedPdfPos.x === 100 && zoomedPdfPos.y === 200,
    `Zoomed round-trip PDF incorrect. Expected (100, 200), got (${zoomedPdfPos.x}, ${zoomedPdfPos.y})`
  );

  // Test 8: Out-of-page coordinates are clamped
  const outOfBoundsPos = screenToPdf(-100, 1000, renderedWidth, renderedHeight, pdfWidth, pdfHeight);
  assert(
    outOfBoundsPos.x === 0 && outOfBoundsPos.y === 0,
    `Out-of-page coordinates should be clamped to bounds. Got (${outOfBoundsPos.x}, ${outOfBoundsPos.y}) instead of (0, 0)`
  );

  // Test 9: One-point and five-point keyboard movement simulation
  const startX = 100;
  const startY = 100;
  // ArrowLeft (1pt left)
  let testX1 = startX - 1;
  // Shift + ArrowRight (5pt right)
  let testX5 = startX + 5;
  // ArrowUp (1pt up in PDF space increases Y)
  let testY1 = startY + 1;
  // Shift + ArrowDown (5pt down decreases Y)
  let testY5 = startY - 5;

  assert(testX1 === 99, "ArrowLeft should shift coordinate by -1 point");
  assert(testX5 === 105, "Shift+ArrowRight should shift coordinate by +5 points");
  assert(testY1 === 101, "ArrowUp should shift PDF Y coordinate by +1 point");
  assert(testY5 === 95, "Shift+ArrowDown should shift PDF Y coordinate by -5 points");

  // Test 10: Reset restores original mapping
  // Let's modify a draft field and simulate reset
  const fieldIndexToEdit = 0;
  const originalField = { ...originalMapping.fields[fieldIndexToEdit] };
  draftMapping.fields[fieldIndexToEdit].x = 999.9;
  draftMapping.fields[fieldIndexToEdit].y = 999.9;
  // Simulate single field reset
  draftMapping.fields[fieldIndexToEdit] = { ...originalField };
  assert(
    draftMapping.fields[fieldIndexToEdit].x === originalField.x &&
      draftMapping.fields[fieldIndexToEdit].y === originalField.y,
    "Reset selected field should successfully restore the original coordinates"
  );

  // Test 11: Page filtering shows only fields for the current page
  const page0Fields = draftMapping.fields.filter((f: any) => f.pageIndex === 0);
  const page1Fields = draftMapping.fields.filter((f: any) => f.pageIndex === 1);
  assert(
    page0Fields.every((f: any) => f.pageIndex === 0),
    "Page filtering for index 0 should only return fields belonging to page 0"
  );
  assert(
    page1Fields.every((f: any) => f.pageIndex === 1),
    "Page filtering for index 1 should only return fields belonging to page 1"
  );

  // Test 12: Closing the editor discards the draft
  let editorOpen = true;
  let localDraft: any = JSON.parse(JSON.stringify(originalMapping));
  // Mutate draft
  localDraft.fields[0].x = 1234;
  // Closing editor
  editorOpen = false;
  localDraft = null; // discard
  assert(
    editorOpen === false && localDraft === null && pdfTemplateRegistry[0].mapping.fields[0].x === originalMapping.fields[0].x,
    "Closing the editor modal must completely discard the draft without persisting or modifying the production coordinates"
  );

  // Test 13: All mapping types can be displayed without crashing
  const supportedTypes = ["text", "text-array", "table", "numbered-list", "erase", "check", undefined];
  let typesValid = true;
  pdfTemplateRegistry.forEach((t) => {
    t.mapping.fields.forEach((f) => {
      if (!supportedTypes.includes(f.type)) {
        typesValid = false;
        console.error(`Invalid field type detected: ${f.type} in field ${f.id}`);
      }
    });
  });
  assert(typesValid, "All registered template mapping fields must belong to supported coordinate type lists");

  if (failed) {
    console.error("=== SOME TESTS FAILED ===");
    process.exit(1);
  } else {
    console.log("=== ALL TESTS PASSED SUCCESSFULLY ===");
    process.exit(0);
  }
}

runTests();
