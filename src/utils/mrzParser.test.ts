import { parseTd3Mrz } from "./mrzParser";

function runTests() {
  let passed = 0;
  let failed = 0;

  function assertEqual(actual: any, expected: any, testName: string) {
    if (actual === expected) {
      console.log(`✅ ${testName}`);
      passed++;
    } else {
      console.error(`❌ ${testName}: Expected ${expected}, got ${actual}`);
      failed++;
    }
  }

  // Test A — Clean sample
  const cleanSample = `
P<CHNZHENGJIAN<<YANGBEN<<<<<<<<<<<<<<<<<<<<<
EF12608921CHN8503208F2901178NGKELMPONBPJB978
  `;
  const resA = parseTd3Mrz(cleanSample)!;
  assertEqual(resA.surname, "ZHENGJIAN", "Test A: Surname");
  assertEqual(resA.givenNames, "YANGBEN", "Test A: Given names");
  assertEqual(resA.fullName, "ZHENGJIAN YANGBEN", "Test A: Display name");
  assertEqual(resA.nationality, "CHN", "Test A: Nationality");
  assertEqual(resA.passportNumber, "EF1260892", "Test A: Passport number");
  assertEqual(resA.birthDate, "1985-03-20", "Test A: Date of birth");
  assertEqual(resA.sex, "female", "Test A: Sex");
  assertEqual(resA.passportExpiryDate, "2029-01-17", "Test A: Expiry date");
  assertEqual(resA.fieldValidation?.passportNumber, true, "Test A: Passport number valid");
  assertEqual(resA.fieldValidation?.birthDate, true, "Test A: Birth date valid");
  assertEqual(resA.fieldValidation?.passportExpiryDate, true, "Test A: Expiry date valid");
  assertEqual(resA.fieldValidation?.composite, true, "Test A: Composite check valid");

  // Test B — Name-separator OCR confusion
  const noisySample = `
P<CHNZHENGJIANKKKYANGBENKKKKKKKKKKKKKKKKKKKK
EF12608921CHN8503208F2901178NGKELMPONBPJB978
  `;
  const resB = parseTd3Mrz(noisySample)!;
  assertEqual(resB.surname, "ZHENGJIAN", "Test B: Surname");
  assertEqual(resB.givenNames, "YANGBEN", "Test B: Given names");
  assertEqual(resB.fullName, "ZHENGJIAN YANGBEN", "Test B: Display name");
  assertEqual(resB.fieldConfidence?.name, "medium", "Test B: Name confidence");

  // Test C — Genuine K inside a name
  const genuineKSample = `
P<CHNBAEK<<GILDONG<<<<<<<<<<<<<<<<<<<<<<<<<<
EF12608921CHN8503208F2901178NGKELMPONBPJB978
  `;
  const resC = parseTd3Mrz(genuineKSample)!;
  assertEqual(resC.surname, "BAEK", "Test C: Surname");
  assertEqual(resC.givenNames, "GILDONG", "Test C: Given names");
  assertEqual(resC.fullName, "BAEK GILDONG", "Test C: Display name");
  assertEqual(resC.fieldConfidence?.name, "high", "Test C: Name confidence");

  // Test D — Nationality confidence independence
  const resD = parseTd3Mrz(noisySample)!;
  assertEqual(resD.nationality, "CHN", "Test D: Nationality");
  assertEqual(resD.fieldConfidence?.nationality, "high", "Test D: Nationality confidence");

  console.log(`\nTests completed. Passed: ${passed}, Failed: ${failed}`);
  if (failed > 0) process.exit(1);
}

runTests();
