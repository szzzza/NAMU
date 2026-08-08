import { validatePdfTemplateMapping } from "./src/services/pdfTemplateMappingService";
import { PdfTemplateMapping } from "./src/types/pdfMapping";
import { pdfTemplateRegistry } from "./src/config/pdfTemplateRegistry";

function assert(condition: boolean, message: string) {
  if (!condition) {
    throw new Error(`Assertion failed: ${message}`);
  }
}

// In-Memory Database to simulate Firestore
const mockFirestoreDB: Record<string, {
  templateKey: string;
  mappingDraft: PdfTemplateMapping;
  mappingDraftVersion: number;
  mappingSchemaVersion: number;
  mappingUpdatedAt: string;
  mappingUpdatedBy: string;

  // Publishing-related fields
  mappingPublished: PdfTemplateMapping | null;
  mappingPublishedVersion: number;
  mappingPublishedAt: string | null;
  mappingPublishedBy: string | null;
  mappingPublishedFromDraftVersion: number | null;

  mappingPreviousPublished: PdfTemplateMapping | null;
  mappingPreviousPublishedVersion: number;
}> = {};

// Cache for resolved mappings
const mockResolvedMappingCache: Record<string, { data: any; timestamp: number }> = {};

function invalidateMockCache(templateKey: string) {
  delete mockResolvedMappingCache[templateKey];
}

// 1. Mock Save Draft
async function mockSaveMappingDraft(
  templateKey: string,
  mapping: PdfTemplateMapping
): Promise<{ success: boolean; error?: string; version?: number }> {
  const validationError = validatePdfTemplateMapping(mapping, templateKey);
  if (validationError) {
    return { success: false, error: validationError };
  }

  const existingDoc = mockFirestoreDB[templateKey];
  const currentVersion = existingDoc?.mappingDraftVersion || 0;
  const nextVersion = currentVersion + 1;

  mockFirestoreDB[templateKey] = {
    ...existingDoc,
    templateKey,
    mappingDraft: JSON.parse(JSON.stringify(mapping)),
    mappingDraftVersion: nextVersion,
    mappingSchemaVersion: 1,
    mappingUpdatedAt: new Date().toISOString(),
    mappingUpdatedBy: "test_user",
    mappingPublished: existingDoc?.mappingPublished || null,
    mappingPublishedVersion: existingDoc?.mappingPublishedVersion || 0,
    mappingPublishedAt: existingDoc?.mappingPublishedAt || null,
    mappingPublishedBy: existingDoc?.mappingPublishedBy || null,
    mappingPublishedFromDraftVersion: existingDoc?.mappingPublishedFromDraftVersion || null,
    mappingPreviousPublished: existingDoc?.mappingPreviousPublished || null,
    mappingPreviousPublishedVersion: existingDoc?.mappingPreviousPublishedVersion || 0,
  };

  return { success: true, version: nextVersion };
}

// 2. Mock Publish Mapping
async function mockPublishMapping(
  templateKey: string,
  expectedDraftVersion: number
): Promise<{ success: boolean; error?: string; conflict?: boolean }> {
  const doc = mockFirestoreDB[templateKey];
  if (!doc) {
    return { success: false, error: "서식 템플릿 문서를 찾을 수 없습니다." };
  }

  if (doc.mappingDraftVersion !== expectedDraftVersion) {
    return {
      success: false,
      conflict: true,
      error: `게시 충돌: 다른 관리자가 수정한 최신 임시 저장 버전(${doc.mappingDraftVersion})이 존재합니다. 새로고침 후 다시 시도해주세요.`,
    };
  }

  const draftMapping = doc.mappingDraft;
  const validationError = validatePdfTemplateMapping(draftMapping, templateKey);
  if (validationError) {
    return { success: false, error: `임시 좌표 유효성 검사 실패: ${validationError}` };
  }

  // Backup current published to previous published
  doc.mappingPreviousPublished = doc.mappingPublished;
  doc.mappingPreviousPublishedVersion = doc.mappingPublishedVersion;

  // Set new published mapping
  doc.mappingPublished = JSON.parse(JSON.stringify(draftMapping));
  doc.mappingPublishedVersion = doc.mappingPublishedVersion + 1;
  doc.mappingPublishedAt = new Date().toISOString();
  doc.mappingPublishedBy = "test_user";
  doc.mappingPublishedFromDraftVersion = expectedDraftVersion;

  invalidateMockCache(templateKey);

  return { success: true };
}

// 3. Mock Rollback Mapping
async function mockRollbackMapping(
  templateKey: string
): Promise<{ success: boolean; error?: string }> {
  const doc = mockFirestoreDB[templateKey];
  if (!doc) {
    return { success: false, error: "서식 템플릿 문서를 찾을 수 없습니다." };
  }

  const prevPublished = doc.mappingPreviousPublished;
  if (!prevPublished) {
    return { success: false, error: "이전 게시 버전이 존재하지 않습니다." };
  }

  const currentPublished = doc.mappingPublished;
  const currentPublishedVersion = doc.mappingPublishedVersion;

  // Restore previous published
  doc.mappingPreviousPublished = currentPublished;
  doc.mappingPreviousPublishedVersion = currentPublishedVersion;

  doc.mappingPublished = JSON.parse(JSON.stringify(prevPublished));
  doc.mappingPublishedVersion = currentPublishedVersion + 1;
  doc.mappingPublishedAt = new Date().toISOString();
  doc.mappingPublishedBy = "test_user";
  doc.mappingPublishedFromDraftVersion = null;

  invalidateMockCache(templateKey);

  return { success: true };
}

// 4. Mock Resolve Production Mapping
async function mockResolveProductionPdfMapping(templateKey: string): Promise<any> {
  if (mockResolvedMappingCache[templateKey]) {
    return mockResolvedMappingCache[templateKey].data;
  }

  const doc = mockFirestoreDB[templateKey];
  if (doc && doc.mappingPublished) {
    const published = doc.mappingPublished;
    const validationError = validatePdfTemplateMapping(published, templateKey);
    if (!validationError) {
      const result = {
        templateKey,
        mapping: published,
        sourceType: "published",
        publishedVersion: doc.mappingPublishedVersion,
      };
      mockResolvedMappingCache[templateKey] = { data: result, timestamp: Date.now() };
      return result;
    }
  }

  // Fallback to built-in registry
  const registryEntry = pdfTemplateRegistry.find((t) => t.templateKey === templateKey);
  if (!registryEntry) {
    throw new Error(`Critical: Canonical templateKey '${templateKey}' not found in registry.`);
  }

  const result = {
    templateKey,
    mapping: registryEntry.mapping,
    sourceType: "built_in",
  };
  mockResolvedMappingCache[templateKey] = { data: result, timestamp: Date.now() };
  return result;
}

async function runTests() {
  console.log("=================================================");
  console.log("STARTING PDF COORDINATE PUBLISH & ROLLBACK TESTS");
  console.log("=================================================");

  const templateKey = "warrant_general";
  const defaultMappingRegistry = pdfTemplateRegistry.find(t => t.templateKey === templateKey);
  assert(!!defaultMappingRegistry, "warrant_general must be in registry");

  const baseMapping: PdfTemplateMapping = JSON.parse(JSON.stringify(defaultMappingRegistry.mapping));
  baseMapping.templateKey = templateKey;

  // --- TEST 1: Fallback to built-in when no published version exists ---
  console.log("\n[TEST 1] Resolving mapping when Firestore is completely empty...");
  let resolved = await mockResolveProductionPdfMapping(templateKey);
  assert(resolved.sourceType === "built_in", "Should fallback to built_in on empty database");
  assert(resolved.mapping.fields.length === baseMapping.fields.length, "Built-in mapping should have correct fields length");
  console.log("✅ TEST 1 PASSED: Correctly falls back to built-in.");

  // --- TEST 2: Save draft and check that it is NOT used in production yet ---
  console.log("\n[TEST 2] Saving draft version 1 but not publishing yet...");
  const draft1 = JSON.parse(JSON.stringify(baseMapping));
  // Mutate one coordinate to identify this specific draft
  draft1.fields[0].x = 999;
  
  const saveRes = await mockSaveMappingDraft(templateKey, draft1);
  assert(saveRes.success, "Save draft should succeed");
  assert(saveRes.version === 1, "Draft version should be 1");

  // Resolve again. Should STILL be built-in because we have not published yet!
  resolved = await mockResolveProductionPdfMapping(templateKey);
  assert(resolved.sourceType === "built_in", "Draft must not be used in production before publishing");
  assert(resolved.mapping.fields[0].x !== 999, "Production mapping must not contain draft mutation yet");
  console.log("✅ TEST 2 PASSED: Unsaved/unpublished draft is safely ignored in production.");

  // --- TEST 3: Conflict detection during publish ---
  console.log("\n[TEST 3] Attempting to publish with wrong expected draft version (conflict detection)...");
  const publishResConflict = await mockPublishMapping(templateKey, 999); // Wrong version
  assert(!publishResConflict.success && publishResConflict.conflict === true, "Should fail with conflict on mismatch");
  console.log("✅ TEST 3 PASSED: Conflict detection works correctly.");

  // --- TEST 4: Successful publishing of version 1 ---
  console.log("\n[TEST 4] Publishing draft version 1...");
  const publishRes = await mockPublishMapping(templateKey, 1);
  assert(publishRes.success, "Publishing draft version 1 should succeed");

  resolved = await mockResolveProductionPdfMapping(templateKey);
  assert(resolved.sourceType === "published", "Should resolve to published mapping now");
  assert(resolved.publishedVersion === 1, "Published version should be 1");
  assert(resolved.mapping.fields[0].x === 999, "Production mapping must now reflect draft 1 coordinates");
  console.log("✅ TEST 4 PASSED: Successfully published and resolved version 1 mapping.");

  // --- TEST 5: Saved draft 2 should NOT affect production until published ---
  console.log("\n[TEST 5] Saving draft version 2 with mutation...");
  const draft2 = JSON.parse(JSON.stringify(baseMapping));
  draft2.fields[0].x = 777; // Another mutation

  const saveRes2 = await mockSaveMappingDraft(templateKey, draft2);
  assert(saveRes2.success, "Save draft 2 should succeed");
  assert(saveRes2.version === 2, "Draft version should now be 2");

  resolved = await mockResolveProductionPdfMapping(templateKey);
  assert(resolved.sourceType === "published", "Should still resolve to published");
  assert(resolved.publishedVersion === 1, "Published version must remain 1");
  assert(resolved.mapping.fields[0].x === 999, "Production mapping must stay on version 1 coordinates (999), not draft 2 (777)");
  console.log("✅ TEST 5 PASSED: Production mapping is isolated from raw draft 2 saves.");

  // --- TEST 6: Publish version 2 and check history backup ---
  console.log("\n[TEST 6] Publishing draft version 2...");
  const publishRes2 = await mockPublishMapping(templateKey, 2);
  assert(publishRes2.success, "Publishing draft version 2 should succeed");

  resolved = await mockResolveProductionPdfMapping(templateKey);
  assert(resolved.sourceType === "published", "Should resolve to published");
  assert(resolved.publishedVersion === 2, "Published version should now be 2");
  assert(resolved.mapping.fields[0].x === 777, "Production mapping must now reflect version 2 coordinates (777)");

  const docInDB = mockFirestoreDB[templateKey];
  assert(docInDB.mappingPreviousPublished !== null, "Previous published should be backed up");
  assert(docInDB.mappingPreviousPublishedVersion === 1, "Backed up version should be 1");
  assert(docInDB.mappingPreviousPublished!.fields[0].x === 999, "Backed up coordinates should be version 1 (999)");
  console.log("✅ TEST 6 PASSED: Published version 2 and backed up version 1 in history.");

  // --- TEST 7: Rollback to previous version ---
  console.log("\n[TEST 7] Performing rollback to previous version...");
  const rollbackRes = await mockRollbackMapping(templateKey);
  assert(rollbackRes.success, "Rollback should succeed");

  resolved = await mockResolveProductionPdfMapping(templateKey);
  assert(resolved.sourceType === "published", "Should resolve to published");
  assert(resolved.publishedVersion === 3, "New published version should be 3 (current + 1)");
  assert(resolved.mapping.fields[0].x === 999, "Production mapping should have rolled back to version 1 coordinates (999)");

  const docInDBAfterRollback = mockFirestoreDB[templateKey];
  assert(docInDBAfterRollback.mappingPreviousPublished!.fields[0].x === 777, "Now previous published should be version 2 coordinates (777)");
  console.log("✅ TEST 7 PASSED: Successfully rolled back to version 1 and kept version 2 as rollback target.");

  // --- TEST 8: Validation failure on publish ---
  console.log("\n[TEST 8] Saving invalid draft and attempting to publish...");
  const invalidDraft = JSON.parse(JSON.stringify(baseMapping));
  invalidDraft.templateKey = "mismatched_key_name"; // Invalid!

  // Save draft ignores validation error during drafting or we can check how mockSave handles it
  const saveInvalidRes = await mockSaveMappingDraft(templateKey, invalidDraft);
  assert(!saveInvalidRes.success, "Save draft should fail validation");
  console.log("✅ TEST 8 PASSED: Validation prevents saving invalid mappings.");

  console.log("\n🎉 ALL TESTS COMPLETED SUCCESSFULLY! 🎉");
}

runTests().catch(err => {
  console.error("❌ TEST RUN FAILED:", err);
  process.exit(1);
});
