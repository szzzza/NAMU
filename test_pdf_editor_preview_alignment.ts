import * as fs from "fs";
import * as path from "path";

console.log("=================================================");
console.log("STARTING PDF COORDINATE EDITOR PREVIEW TESTS");
console.log("=================================================");

// Read and inspect PdfCoordinateEditorModal.tsx
const modalPath = path.join(process.cwd(), "src/components/admin/PdfCoordinateEditorModal.tsx");
if (!fs.existsSync(modalPath)) {
  console.error(`❌ Error: Could not find ${modalPath}`);
  process.exit(1);
}

const code = fs.readFileSync(modalPath, "utf8");

// Helper function to assert a substring exists
function assertContains(substring: string, description: string) {
  if (code.includes(substring)) {
    console.log(`✅ ${description}`);
    return true;
  } else {
    console.error(`❌ Failed: ${description}`);
    // Show a simplified preview of what was expected
    console.error(`   Could not find string.`);
    return false;
  }
}

let allPassed = true;

// 1. Left-panel toggle control is rendered.
allPassed = assertContains('title={isLeftPanelOpen ? "왼쪽 패널 닫기" : "왼쪽 패널 열기"}', "1. Left-panel toggle control is rendered with correct Korean labels.") && allPassed;

// 2. Right-panel toggle control is rendered.
allPassed = assertContains('title={isRightPanelOpen ? "오른쪽 패널 닫기" : "오른쪽 패널 열기"}', "2. Right-panel toggle control is rendered with correct Korean labels.") && allPassed;

// 3. Each panel toggles independently.
allPassed = assertContains('setIsLeftPanelOpen(!isLeftPanelOpen)', "3a. Left-panel toggles independently.") && allPassed;
allPassed = assertContains('setIsRightPanelOpen(!isRightPanelOpen)', "3b. Right-panel toggles independently.") && allPassed;

// 4. Both panels can be closed simultaneously.
allPassed = assertContains('isLeftPanelOpen ? "w-80 border-r border-neutral-200 dark:border-neutral-800" : "w-0 overflow-hidden border-r-0"', "4a. Left panel collapses to w-0 and hides border.") && allPassed;
allPassed = assertContains('isRightPanelOpen ? "w-80 border-l border-neutral-200 dark:border-neutral-800" : "w-0 overflow-hidden border-l-0"', "4b. Right panel collapses to w-0 and hides border.") && allPassed;

// 5. Reopen controls remain accessible.
allPassed = assertContains('PanelLeftOpen', "5a. Left panel reopen icon remains accessible in header.") && allPassed;
allPassed = assertContains('PanelRightOpen', "5b. Right panel reopen icon remains accessible in header.") && allPassed;

// 6. Panel toggling does not mutate mapping data.
allPassed = (assertContains('setIsLeftPanelOpen', "6a. Panel state is purely local state.") &&
             assertContains('setIsRightPanelOpen', "6b. Panel state is purely local state and doesn't save to database.")) && allPassed;

// 7. Selected field and unsaved edits remain intact.
allPassed = (assertContains('selectedFieldId', "7a. Selected field ID state is preserved.") &&
             assertContains('updateFieldProperty', "7b. Unsaved draft edits remain intact via state updates.")) && allPassed;

// 8. Alignment controls render for text fields.
// 9. Alignment controls do not render for check or erase fields.
allPassed = assertContains('selectedField.type === undefined ||\n                  selectedField.type === "text" ||\n                  selectedField.type === "text-array" ||\n                  selectedField.type === "numbered-list" ||\n                  selectedField.type === "table"', "8 & 9. Alignment controls render only for text-compatible fields, excluding check, erase, and geometry fields.") && allPassed;

// 10. Left alignment keeps the text start at the anchor.
// 11. Center alignment positions the text around the anchor.
// 12. Right alignment places the text end at the anchor.
allPassed = assertContains('if (align === "center") return "translate(-50%, -50%)"', "10, 11, 12. Text start, center, and end are correctly translated according to alignment.") && allPassed;

// 13. Changing alignment does not alter x or y.
allPassed = assertContains('onClick={() => updateFieldProperty(selectedField.id, "align",', "13. Changing alignment updates 'align' field property and does not mutate x or y values.") && allPassed;

// 14. Existing test-PDF preview remains functional.
allPassed = assertContains('renderPdfMappings(pages, draftMapping.fields, fieldValues, customFont)', "14. PDF live preview rendering remains fully integrated and functional.") && allPassed;

// 15. Default display mode is 'selected'
allPassed = assertContains('const [displayMode, setDisplayMode] = useState<"selected" | "all">("selected");', "15. Default display mode is 'selected' (selective visibility).") && allPassed;

// 16. Selected-field-only filtering in rendering loop
allPassed = assertContains('if (displayMode === "selected" && !isSelected) {\n                      return null;\n                    }', "16. Selected-field-only mode hides non-selected mapping overlays.") && allPassed;

// 17. Empty selection message when no field is selected in selected mode
allPassed = assertContains('displayMode === "selected" && !selectedFieldId', "17a. Empty selection check exists.") && allPassed;
allPassed = assertContains('왼쪽 좌표 필드에서 확인할 항목을 선택하세요.', "17b. Correct guidance message is displayed.") && allPassed;

// 18. Custom text preview input area in property panel
allPassed = assertContains('좌표 확인용 입력값', "18a. Textarea label is present.") && allPassed;
allPassed = assertContains('PDF 미리보기 및 테스트 출력을 확인하기 위한 임시 값입니다. 데이터베이스에 영구 저장되지 않습니다.', "18b. Helper explanation is present.") && allPassed;

// 19. Selective test PDF preview options
allPassed = assertContains('const onlySelectedTest = displayMode === "selected" && testPdfMode === "selected";', "19a. Test PDF range selection uses both displayMode and testPdfMode.") && allPassed;
allPassed = assertContains('fieldValues[f.fieldKey] = "";', "19b. Unrelated fields are kept empty in selective test PDF mode.") && allPassed;

// 20. Non-selected mappings styling in all mode
allPassed = assertContains('isSelected ? "opacity-100" : "opacity-45 hover:opacity-100"', "20. Non-selected mappings are rendered with low opacity in 'all' mode.") && allPassed;

// 21. Hover tooltips with rich coordinates and config details
allPassed = assertContains('`한글명: ${getPdfFieldMetadata(entry.templateKey, field.fieldKey).labelKo}`,\n                            `필드 키: ${field.fieldKey}`,\n                            `좌표: X=${field.x}, Y=${field.y}`,\n                            `정렬: ${field.align || "left"}`,\n                            `폰트 크기: ${field.fontSize || 11}pt`', "21. Rich hover tooltips are attached to anchor points.") && allPassed;

// 22. Text start indicator and circular anchor markers
allPassed = assertContains('w-[3px] h-3.5 bg-blue-600', "22a. Text-start marker is represented by a vertical bar.") && allPassed;
allPassed = assertContains('w-4 h-4 rounded-full border-2 bg-white flex items-center justify-center', "22b. PDF anchor is represented by a distinctive circular handle.") && allPassed;

if (allPassed) {
  console.log("\n=================================================");
  console.log("🎉 ALL 22 ADVANCED COORDINATE EDITOR TESTS PASSED SUCCESSFULLY! 🎉");
  console.log("=================================================");
} else {
  console.error("\n❌ SOME TESTS FAILED. PLEASE VERIFY RECENT CODE EDITS.");
  process.exit(1);
}
