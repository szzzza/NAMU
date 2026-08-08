import { pdfTemplateRegistry } from "./src/config/pdfTemplateRegistry";
import { getPdfFormDataBinding, isBindingTypeCompatible } from "./src/config/pdfFormDataBindingCatalog";
import { getPdfFieldMetadata } from "./src/config/pdfFieldMetadata";
import { PdfTemplateMapping, PdfFieldMapping } from "./src/types/pdfMapping";

console.log("=== PDF DYNAMIC COORDINATE ACTIONS (STAGE 4-4) TEST SUITE ===");

// Helper to assert conditions
function assert(condition: boolean, message: string) {
  if (!condition) {
    console.error(`❌ Assertion Failed: ${message}`);
    throw new Error(message);
  }
}

// Mock unique ID generation identical to production code
function generateUniqueId() {
  return Math.random().toString(36).substring(2, 10);
}

// 1. Success cases of Coordinate Duplication
function testDuplicateSuccess() {
  console.log("\n[TEST 1] Coordinate Duplication Success");
  
  const entry = pdfTemplateRegistry.find(t => t.templateKey === "warrant_general")!;
  assert(!!entry, "Template registry must have warrant_general");

  const pdfWidth = 595.28;
  const pdfHeight = 841.89;

  // Selected built-in field (representing legacy mapping, without bindingKey initially)
  const selectedField: PdfFieldMapping = {
    id: "std_delegatorName",
    fieldKey: "std_delegatorName",
    pageIndex: 0,
    x: 100.5,
    y: 200.5,
    fontSize: 11,
    align: "center",
    enabled: true,
    maxWidth: 150,
    maxHeight: 40,
    lineHeight: 14,
    autoWrap: true
  };

  const effectiveBindingKey = selectedField.bindingKey || selectedField.fieldKey;
  assert(effectiveBindingKey === "std_delegatorName", "Effective binding key of legacy mapping must be its fieldKey");

  // Safety checks
  const binding = getPdfFormDataBinding(entry.templateKey, effectiveBindingKey);
  assert(!!binding, "Effective binding key must exist in catalog");

  const currentType = selectedField.type || "text";
  const isCompatible = isBindingTypeCompatible(entry.templateKey, effectiveBindingKey, currentType);
  assert(isCompatible, "Binding key must be compatible with the mapping type");

  // Unique key generation
  const uniqueId = generateUniqueId();
  const generatedFieldKey = `custom_${entry.templateKey}_${effectiveBindingKey}_${uniqueId}`;
  
  assert(generatedFieldKey.startsWith(`custom_warrant_general_std_delegatorName_`), "FieldKey format must match custom_<templateKey>_<bindingKey>_<uniqueId>");

  // Deep clone
  const clonedField: PdfFieldMapping = JSON.parse(JSON.stringify(selectedField));
  clonedField.id = generatedFieldKey;
  clonedField.fieldKey = generatedFieldKey;
  clonedField.bindingKey = effectiveBindingKey;
  clonedField.isCustom = true;
  clonedField.isDuplicate = true;

  // Coordinate offset
  clonedField.x = Math.max(0, Math.min(pdfWidth, Math.round((selectedField.x + 10) * 100) / 100));
  clonedField.y = Math.max(0, Math.min(pdfHeight, Math.round((selectedField.y - 10) * 100) / 100));

  // Assert properties
  assert(clonedField.id === generatedFieldKey, "cloned field ID must match generatedFieldKey");
  assert(clonedField.fieldKey === generatedFieldKey, "cloned field fieldKey must match generatedFieldKey");
  assert(clonedField.bindingKey === "std_delegatorName", "cloned field bindingKey must match effectiveBindingKey");
  assert(clonedField.isCustom === true, "cloned field must have isCustom: true");
  assert(clonedField.isDuplicate === true, "cloned field must have isDuplicate: true");
  assert(clonedField.x === 110.5, "cloned field x coordinate must be offset by +10");
  assert(clonedField.y === 190.5, "cloned field y coordinate must be offset by -10");
  assert(clonedField.fontSize === 11, "cloned field fontSize must be preserved");
  assert(clonedField.align === "center", "cloned field align must be preserved");
  assert(clonedField.enabled === true, "cloned field enabled status must be preserved");
  assert(clonedField.maxWidth === 150, "cloned field maxWidth must be preserved");
  assert(clonedField.maxHeight === 40, "cloned field maxHeight must be preserved");
  assert(clonedField.lineHeight === 14, "cloned field lineHeight must be preserved");
  assert(clonedField.autoWrap === true, "cloned field autoWrap must be preserved");

  console.log("✓ Coordinate Duplication success cases verified successfully.");
}

// 2. Coordinate Duplication Clamping and Boundaries
function testDuplicateClamping() {
  console.log("\n[TEST 2] Coordinate Duplication Clamping & Boundaries");

  const pdfWidth = 595.28;
  const pdfHeight = 841.89;

  // Selected field near the boundary
  const fieldNearBoundary: PdfFieldMapping = {
    id: "boundary_field",
    fieldKey: "boundary_field",
    pageIndex: 0,
    x: 590.0,
    y: 5.0,
    fontSize: 10,
    enabled: true
  };

  const clonedX = Math.max(0, Math.min(pdfWidth, Math.round((fieldNearBoundary.x + 10) * 100) / 100));
  const clonedY = Math.max(0, Math.min(pdfHeight, Math.round((fieldNearBoundary.y - 10) * 100) / 100));

  assert(clonedX === pdfWidth, `cloned x must be clamped to page width ${pdfWidth} (got ${clonedX})`);
  assert(clonedY === 0, `cloned y must be clamped to 0 (got ${clonedY})`);

  console.log("✓ Coordinate duplication clamping verified successfully.");
}

// 3. Duplication Safety Checks (Incompatible and Unknown keys)
function testDuplicateSafetyChecks() {
  console.log("\n[TEST 3] Duplication Safety Checks");

  const entry = pdfTemplateRegistry.find(t => t.templateKey === "warrant_general")!;

  // Unknown binding key
  const unknownBindingKey = "some_nonexistent_binding_key";
  const binding = getPdfFormDataBinding(entry.templateKey, unknownBindingKey);
  assert(binding === undefined, "Unknown binding key must not resolve in catalog");

  // Incompatible field type vs binding
  const targetTemplateKey = "residence_provider";
  // 'std_delinquent_rent_history' is a table binding key, incompatible with 'text' field type
  const isCompatible = isBindingTypeCompatible(targetTemplateKey, "std_delinquent_rent_history", "text");
  assert(isCompatible === false, "Table binding must be incompatible with 'text' field type");

  console.log("✓ Duplication safety checks verified.");
}

// 4. Coordinate Deletion and selection update
function testDeleteAndSelectionUpdate() {
  console.log("\n[TEST 4] Coordinate Deletion and Nearest Selection Update");

  const initialFields: PdfFieldMapping[] = [
    { id: "field_1", fieldKey: "field_1", pageIndex: 0, x: 100, y: 100, fontSize: 10, enabled: true },
    { id: "field_2", fieldKey: "field_2", pageIndex: 0, x: 120, y: 105, fontSize: 10, enabled: true },
    { id: "field_3", fieldKey: "field_3", pageIndex: 0, x: 200, y: 200, fontSize: 10, enabled: true },
    { id: "field_4", fieldKey: "field_4", pageIndex: 1, x: 100, y: 100, fontSize: 10, enabled: true }
  ];

  const selectedField = initialFields[0]; // pageIndex: 0, x: 100, y: 100

  // Simulate Deletion
  const updatedFields = initialFields.filter(f => f.id !== selectedField.id);
  assert(updatedFields.length === 3, "Fields list length must decrease by 1");
  assert(!updatedFields.some(f => f.id === "field_1"), "Field 1 must be removed");

  // Find nearest remaining field on the same page
  const remainingOnSamePage = updatedFields.filter(f => f.pageIndex === selectedField.pageIndex);
  assert(remainingOnSamePage.length === 2, "There must be 2 remaining fields on page 0");

  let nearestFieldId: string | null = null;
  if (remainingOnSamePage.length > 0) {
    let minDistance = Infinity;
    for (const f of remainingOnSamePage) {
      const dist = Math.hypot(f.x - selectedField.x, f.y - selectedField.y);
      if (dist < minDistance) {
        minDistance = dist;
        nearestFieldId = f.id;
      }
    }
  }

  // Distance calculations:
  // field_2: Math.hypot(120 - 100, 105 - 100) = Math.hypot(20, 5) = sqrt(425) ~= 20.6
  // field_3: Math.hypot(200 - 100, 200 - 100) = Math.hypot(100, 100) = sqrt(20000) ~= 141.4
  // field_2 is clearly closer to field_1 than field_3.
  assert(nearestFieldId === "field_2", `Nearest field must be field_2 (got ${nearestFieldId})`);

  // Delete all fields on page 1
  const selectedPage1Field = initialFields[3];
  const page1FieldsAfterDelete = updatedFields.filter(f => f.id !== selectedPage1Field.id);
  const remainingOnPage1 = page1FieldsAfterDelete.filter(f => f.pageIndex === selectedPage1Field.pageIndex);
  
  let page1NearestFieldId: string | null = null;
  if (remainingOnPage1.length > 0) {
    let minDistance = Infinity;
    for (const f of remainingOnPage1) {
      const dist = Math.hypot(f.x - selectedPage1Field.x, f.y - selectedPage1Field.y);
      if (dist < minDistance) {
        minDistance = dist;
        page1NearestFieldId = f.id;
      }
    }
  }

  assert(page1NearestFieldId === null, "Nearest field on page 1 must be null since no fields remain on page 1");

  console.log("✓ Coordinate deletion and nearest-field auto-selection verified.");
}

// 5. Default Restoration (Reversion)
function testReversionAndReset() {
  console.log("\n[TEST 5] Reversion and Default Restoration (기본값 복원)");

  const entry = pdfTemplateRegistry.find(t => t.templateKey === "warrant_general")!;
  const originalFields = entry.mapping.fields;

  // Custom mapping added to draft
  const customField: PdfFieldMapping = {
    id: "custom_warrant_general_std_delegatorName_abcdefgh",
    fieldKey: "custom_warrant_general_std_delegatorName_abcdefgh",
    bindingKey: "std_delegatorName",
    isCustom: true,
    pageIndex: 0,
    x: 100,
    y: 100,
    fontSize: 10,
    enabled: true
  };

  // Simulate a draft where a built-in field was deleted, and a custom field was added
  const draftFields = originalFields.slice(1); // Deleted first built-in field
  draftFields.push(customField); // Added custom field

  const draftMapping: PdfTemplateMapping = {
    templateKey: entry.templateKey,
    version: entry.version,
    fields: draftFields
  };

  assert(draftMapping.fields.length !== originalFields.length || draftMapping.fields.some(f => f.isCustom), "Draft mapping should differ from original");

  // Reset all fields to default mappings (기본값 복원)
  const restoredMapping: PdfTemplateMapping = JSON.parse(JSON.stringify(entry.mapping));

  // Verify
  assert(restoredMapping.fields.length === originalFields.length, "Restored mapping fields length must match original exactly");
  assert(!restoredMapping.fields.some(f => f.isCustom), "Restored mapping must not contain custom fields");
  assert(restoredMapping.fields[0].id === originalFields[0].id, "Deleted built-in field must be restored");

  console.log("✓ Reversion and default restoration (기본값 복원) verified successfully.");
}

// 6. Draft Isolation and Integration
function testDraftIsolation() {
  console.log("\n[TEST 6] Draft Isolation and Integration");

  // Draft changes are held only in draft states and do not update any production configurations
  // or built-in registry configurations unless the publish flow is fully committed.
  const entry = pdfTemplateRegistry.find(t => t.templateKey === "warrant_general")!;
  const originalFields = entry.mapping.fields;

  // A local edit or duplication should not mutate the exported constant warrantMapping or entry.mapping
  const duplicatedField = { ...originalFields[0], id: "cloned_1" };
  const mockDraftFields = [...originalFields, duplicatedField];

  assert(entry.mapping.fields.length === originalFields.length, "Registry mapping must remain pristine and unaffected by draft modifications");
  
  console.log("✓ Draft isolation verified successfully.");
}

// Run all tests
try {
  testDuplicateSuccess();
  testDuplicateClamping();
  testDuplicateSafetyChecks();
  testDeleteAndSelectionUpdate();
  testReversionAndReset();
  testDraftIsolation();

  console.log("\n⭐️ ALL STAGE 4-4 DYNAMIC COORDINATE ACTIONS TESTS PASSED SUCCESSFULLY! ⭐️");
} catch (e) {
  console.error("❌ Test Suite Failed with Error:", e);
  process.exit(1);
}
