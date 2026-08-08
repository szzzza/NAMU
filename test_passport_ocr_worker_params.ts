import { OcrSession } from "./src/services/ocr/ocrWorkerService.js";

async function runTests() {
  console.log("=== Running Worker Parameter Restoration Tests ===");

  const session = new OcrSession();
  
  // Fake worker injection to avoid starting Tesseract and speeding up tests
  (session as any).worker = {
    setParameters: async (params: any) => {
       // mock implementation
    },
    terminate: async () => {},
    recognize: async (blob: any, options: any, signal: any) => {
       if (blob === "fail") throw new Error("mock error");
       return { data: { text: "mock result" } };
    }
  };
  (session as any).isTerminated = false;
  
  let passed = 0;
  let failed = 0;
  
  const attemptRecovery = async (blob: any, psm: string) => {
    const previousParams = await session.getParameters();
    const prevPsm = previousParams.tessedit_pageseg_mode || '3';
    const prevWhitelist = previousParams.tessedit_char_whitelist || '';
    
    const options: any = { tessedit_pageseg_mode: psm };
    options.tessedit_char_whitelist = "ABC";
    
    try {
      await session.setParameters(options);
      await (session as any).worker.recognize(blob, {}, null);
    } finally {
      await session.setParameters({ 
        tessedit_pageseg_mode: prevPsm, 
        tessedit_char_whitelist: prevWhitelist 
      });
    }
  };

  try {
    // 1. Initial defaults
    const p1 = await session.getParameters();
    if (p1.tessedit_pageseg_mode === '3' && p1.tessedit_char_whitelist === '') {
      console.log("✓ Scenario 1: Initial parameters default to 3 and empty string");
      passed++;
    } else {
      console.error("✗ Scenario 1: Initial parameters wrong", p1);
      failed++;
    }

    // 2. Recovery succeeds
    await session.setParameters({ tessedit_pageseg_mode: '1', tessedit_char_whitelist: 'XYZ' });
    await attemptRecovery("success", "11");
    const p2 = await session.getParameters();
    if (p2.tessedit_pageseg_mode === '1' && p2.tessedit_char_whitelist === 'XYZ') {
      console.log("✓ Scenario 2: Parameters restored exactly after successful recovery");
      passed++;
    } else {
      console.error("✗ Scenario 2: Parameters not restored", p2);
      failed++;
    }

    // 3. Recovery recognition throws
    try {
      await attemptRecovery("fail", "7");
    } catch(e) {}
    
    const p3 = await session.getParameters();
    if (p3.tessedit_pageseg_mode === '1' && p3.tessedit_char_whitelist === 'XYZ') {
      console.log("✓ Scenario 3: Parameters restored exactly in finally block after error");
      passed++;
    } else {
      console.error("✗ Scenario 3: Parameters not restored after error", p3);
      failed++;
    }

  } catch (err) {
    console.error("Test execution failed:", err);
    failed++;
  }

  console.log(`\nTests completed: ${passed} passed, ${failed} failed`);
  if (failed > 0) process.exit(1);
}

runTests();
