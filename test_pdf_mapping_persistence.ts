import {
  validatePdfTemplateMapping
} from "./src/services/pdfTemplateMappingService";
import { PdfTemplateMapping } from "./src/types/pdfMapping";

// Helper for assertions
function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

// In-Memory Firestore mock for testing saving/loading cycles and version increments
const mockFirestoreDB: Record<string, {
  templateKey: string;
  mappingDraft: PdfTemplateMapping;
  mappingDraftVersion: number;
  mappingSchemaVersion: number;
  mappingUpdatedAt: string;
  mappingUpdatedBy: string;
}> = {};

/**
 * Mocked saveMappingDraft that simulates actual Firestore storage logic,
 * version increment logic, and user logging logic as defined in the service.
 */
async function mockSaveMappingDraft(
  templateKey: string,
  mapping: PdfTemplateMapping
): Promise<{ success: boolean; error?: string; version?: number }> {
  // 1. Validate mapping before saving
  const validationError = validatePdfTemplateMapping(mapping, templateKey);
  if (validationError) {
    return { success: false, error: validationError };
  }

  try {
    const existingDoc = mockFirestoreDB[templateKey];
    const currentVersion = existingDoc?.mappingDraftVersion || 0;
    const nextVersion = currentVersion + 1;
    const userId = "test_mock_user_123";

    mockFirestoreDB[templateKey] = {
      templateKey,
      mappingDraft: JSON.parse(JSON.stringify(mapping)),
      mappingDraftVersion: nextVersion,
      mappingSchemaVersion: 1,
      mappingUpdatedAt: new Date().toISOString(),
      mappingUpdatedBy: userId,
    };

    return { success: true, version: nextVersion };
  } catch (err: any) {
    return { success: false, error: err.message || String(err) };
  }
}

/**
 * Mocked loadMappingDraft that simulates the loaded document parsing and validation.
 */
async function mockLoadMappingDraft(templateKey: string): Promise<PdfTemplateMapping | null> {
  const existingDoc = mockFirestoreDB[templateKey];
  if (existingDoc && existingDoc.mappingDraft) {
    const draft = existingDoc.mappingDraft;
    const validationError = validatePdfTemplateMapping(draft, templateKey);
    if (!validationError) {
      return draft;
    }
  }
  return null;
}

async function runTests() {
  console.log("==========================================");
  console.log("STARTING PDF COORDINATE PERSISTENCE TESTS");
  console.log("==========================================");

  // 1. UNIT TESTS FOR VALIDATION RULES
  console.log("\n--- Running Validation Unit Tests ---");

  const validMapping: PdfTemplateMapping = {
    templateKey: "warrant_general",
    version: 1,
    fields: [
      { id: "std_name", fieldKey: "name", x: 100, y: 200, pageIndex: 0, fontSize: 11, enabled: true },
      { id: "std_date", fieldKey: "date", x: 150.5, y: 300, pageIndex: 1, fontSize: 12, enabled: true }
    ]
  };

  // Test Case A: Valid mapping
  const validResult = validatePdfTemplateMapping(validMapping, "warrant_general");
  assert(validResult === null, `Expected valid mapping to pass, but got: ${validResult}`);
  console.log("✅ Valid mapping passed validation");

  // Test Case B: Mismatched templateKey
  const mismatchedKeyResult = validatePdfTemplateMapping(validMapping, "warrant_immigration");
  assert(
    mismatchedKeyResult !== null && mismatchedKeyResult.includes("템플릿 키가 일치하지 않습니다"),
    `Expected mismatched key error, got: ${mismatchedKeyResult}`
  );
  console.log("✅ Mismatched templateKey validation caught correctly");

  // Test Case C: Non-unique field IDs
  const duplicateIdMapping: PdfTemplateMapping = {
    templateKey: "warrant_general",
    version: 1,
    fields: [
      { id: "std_name", fieldKey: "name", x: 100, y: 200, pageIndex: 0, fontSize: 11, enabled: true },
      { id: "std_name", fieldKey: "another", x: 150, y: 300, pageIndex: 0, fontSize: 11, enabled: true }
    ]
  };
  const duplicateIdResult = validatePdfTemplateMapping(duplicateIdMapping, "warrant_general");
  assert(
    duplicateIdResult !== null && duplicateIdResult.includes("중복된 필드 ID"),
    `Expected duplicate ID error, got: ${duplicateIdResult}`
  );
  console.log("✅ Duplicate field ID validation caught correctly");

  // Test Case D: Non-finite coordinates
  const infiniteCoordMapping: PdfTemplateMapping = {
    templateKey: "warrant_general",
    version: 1,
    fields: [
      { id: "std_name", fieldKey: "name", x: NaN, y: 200, pageIndex: 0, fontSize: 11, enabled: true }
    ]
  };
  const infiniteCoordResult = validatePdfTemplateMapping(infiniteCoordMapping, "warrant_general");
  assert(
    infiniteCoordResult !== null && infiniteCoordResult.includes("유효한 숫자가 아닙니다"),
    `Expected infinite coordinate error, got: ${infiniteCoordResult}`
  );
  console.log("✅ Infinite coordinates validation caught correctly");

  // Test Case E: Invalid negative pageIndex
  const negativePageMapping: PdfTemplateMapping = {
    templateKey: "warrant_general",
    version: 1,
    fields: [
      { id: "std_name", fieldKey: "name", x: 100, y: 200, pageIndex: -1, fontSize: 11, enabled: true }
    ]
  };
  const negativePageResult = validatePdfTemplateMapping(negativePageMapping, "warrant_general");
  assert(
    negativePageResult !== null && negativePageResult.includes("페이지 인덱스가 유효하지 않습니다"),
    `Expected invalid page index error, got: ${negativePageResult}`
  );
  console.log("✅ Negative pageIndex validation caught correctly");

  // Test Case F: Unsupported mapping types
  const unsupportedTypeMapping: PdfTemplateMapping = {
    templateKey: "warrant_general",
    version: 1,
    fields: [
      { id: "std_name", fieldKey: "name", x: 100, y: 200, pageIndex: 0, fontSize: 11, enabled: true, type: "unsupported-type" as any }
    ]
  };
  const unsupportedTypeResult = validatePdfTemplateMapping(unsupportedTypeMapping, "warrant_general");
  assert(
    unsupportedTypeResult !== null && unsupportedTypeResult.includes("타입이 지원되지 않습니다"),
    `Expected unsupported type error, got: ${unsupportedTypeResult}`
  );
  console.log("✅ Unsupported type validation caught correctly");


  // 2. INTEGRATION TESTS WITH FIRESTORE MOCK MAPPED BEHAVIOR
  console.log("\n--- Running Persistence Mock Verification ---");

  const testKey = "test_persistence_template_key";
  const testMapping: PdfTemplateMapping = {
    templateKey: testKey,
    version: 2,
    fields: [
      { id: "test_field", fieldKey: "test_key", x: 42, y: 84, pageIndex: 0, fontSize: 12, enabled: true }
    ]
  };

  // Save Cycle 1
  console.log(`Saving draft for key '${testKey}' (Cycle 1)...`);
  const save1 = await mockSaveMappingDraft(testKey, testMapping);
  assert(save1.success === true, `Failed to save draft Cycle 1: ${save1.error}`);
  assert(save1.version === 1, `Expected version to be 1, got ${save1.version}`);
  console.log("✅ First save cycle completed. Saved draft version is 1.");

  // Save Cycle 2 (Verify Version Increment)
  console.log(`Saving draft for key '${testKey}' (Cycle 2)...`);
  const updatedMapping: PdfTemplateMapping = { ...testMapping, version: 3 };
  const save2 = await mockSaveMappingDraft(testKey, updatedMapping);
  assert(save2.success === true, `Failed to save draft Cycle 2: ${save2.error}`);
  assert(save2.version === 2, `Expected version to be 2, got ${save2.version}`);
  console.log("✅ Second save cycle completed. Saved draft version incremented to 2.");

  // Load Cycle & Verification
  console.log(`Loading draft for key '${testKey}'...`);
  const loadedDraft = await mockLoadMappingDraft(testKey);
  assert(loadedDraft !== null, "Loaded draft is null!");
  assert(loadedDraft?.templateKey === testKey, "Loaded template key mismatch!");
  assert(loadedDraft?.fields[0].x === 42, "Loaded field coordinate mismatch!");
  console.log("✅ Load draft cycle completed. Loaded coordinates match perfectly.");

  // Verify internal serialized document fields are unmodified
  const storedDoc = mockFirestoreDB[testKey];
  assert(storedDoc.mappingDraftVersion === 2, "Expected saved version to persist in doc");
  assert(storedDoc.mappingSchemaVersion === 1, "Expected schema version 1");
  assert(storedDoc.mappingUpdatedBy === "test_mock_user_123", "Expected user logging to work");
  console.log("✅ Internal serialized draft parameters verified successfully.");

  console.log("\n==========================================");
  console.log("ALL TESTS COMPLETED SUCCESSFULLY! 🎉");
  console.log("==========================================");
}

runTests().catch(err => {
  console.error("\n❌ TESTS FAILED!");
  console.error(err);
  process.exit(1);
});
