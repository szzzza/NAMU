import { resolveRequiredDocToTemplateKey } from "./src/services/productionPdfTemplateService";

interface TestItem {
  id?: string;
  templateId?: string;
  text?: string;
  name?: string;
  fileName?: string;
  templateKey?: string;
  linkedTemplateKey?: string;
}

interface TestTemplate {
  id?: string;
  name?: string;
  fileName?: string;
  templateKey?: string;
  linkedTemplateKey?: string;
  files?: Array<{ fileCategory: string; fileName: string; driveFileId?: string; fileData?: string }>;
}

function runTests() {
  console.log("=== STARTING WRITABLE PDF FORM GENERATION LINKAGE TESTS ===");

  const testCases: Array<{
    item: TestItem;
    matchedTemplate?: TestTemplate;
    expectedKey: string | null;
    description: string;
  }> = [
    {
      description: "Priority 1: Explicit templateKey on required-doc item",
      item: { templateKey: "warrant_immigration" },
      expectedKey: "warrant_immigration",
    },
    {
      description: "Priority 1: Explicit linkedTemplateKey on matched template",
      item: { text: "Some random document" },
      matchedTemplate: { linkedTemplateKey: "integrated_application" },
      expectedKey: "integrated_application",
    },
    {
      description: "Priority 2: Exact registry ID in item id",
      item: { id: "residence_provider" },
      expectedKey: "residence_provider",
    },
    {
      description: "Priority 2: Exact registry ID in item templateId",
      item: { templateId: "agency_confirmation" },
      expectedKey: "agency_confirmation",
    },
    {
      description: "Priority 3: Filename matching 'warrant.pdf'",
      item: { text: "위임장" },
      matchedTemplate: { fileName: "warrant.pdf" },
      expectedKey: "warrant_general",
    },
    {
      description: "Priority 3: Match from templates files array",
      item: { text: "거주제공지" },
      matchedTemplate: {
        files: [
          { fileCategory: "general_pdf", fileName: "unrelated.pdf" },
          { fileCategory: "write_pdf", fileName: "거주숙소제공확인서.pdf" },
        ]
      },
      expectedKey: "residence_provider",
    },
    {
      description: "Priority 4: Korean alias '위임장(출입국)'",
      item: { text: "위임장(출입국)" },
      expectedKey: "warrant_immigration",
    },
    {
      description: "Priority 4: Korean alias '통합신청서(신고서)' with whitespace",
      item: { text: " 통합 신청서 ( 신고서 ) " },
      expectedKey: "integrated_application",
    },
    {
      description: "Unmatched document resolves to null",
      item: { text: "여권 사본" },
      expectedKey: null,
    },
  ];

  let successCount = 0;
  for (let i = 0; i < testCases.length; i++) {
    const tc = testCases[i];
    const resolvedKey = resolveRequiredDocToTemplateKey(tc.item, tc.matchedTemplate);
    if (resolvedKey === tc.expectedKey) {
      console.log(`✅ TEST ${i + 1} PASSED: ${tc.description}`);
      successCount++;
    } else {
      console.error(
        `❌ TEST ${i + 1} FAILED: ${tc.description}\n` +
        `   Expected: ${tc.expectedKey}\n` +
        `   Got:      ${resolvedKey}`
      );
    }
  }

  console.log(`\n=== RESULTS: ${successCount} / ${testCases.length} TESTS PASSED ===\n`);
  if (successCount === testCases.length) {
    console.log("🎉 ALL TESTS PASSED SUCCESSFULLY!");
  } else {
    process.exit(1);
  }
}

runTests();
