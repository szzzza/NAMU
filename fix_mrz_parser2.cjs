const fs = require('fs');
const file = 'src/utils/mrzParser.ts';
let content = fs.readFileSync(file, 'utf8');

const fieldValidationBlock = `  const validationErrors: string[] = [];
  const fieldValidation: Record<string, boolean> = {
    passportNumber: true,
    birthDate: true,
    passportExpiryDate: true,
    composite: true,
    name: nameConfidence === "high",
    nationality: /^[A-Z]{3}$/.test(mrzLine2.slice(10, 13)),
  };

  // Line 1 Fields: P<KORNAME<<GIVEN<<<<...
  const issuingState = correctToAlphabetic(mrzLine1.slice(2, 5));
  const rawNameBlock = mrzLine1.slice(5, 44);
  const { surname, givenNames, fullName, confidence: nameConfidence } = repairNameField(rawNameBlock);`;

const newBlock = `  const validationErrors: string[] = [];

  // Line 1 Fields: P<KORNAME<<GIVEN<<<<...
  const issuingState = correctToAlphabetic(mrzLine1.slice(2, 5));
  const rawNameBlock = mrzLine1.slice(5, 44);
  const { surname, givenNames, fullName, confidence: nameConfidence } = repairNameField(rawNameBlock);

  const fieldValidation: Record<string, boolean> = {
    passportNumber: true,
    birthDate: true,
    passportExpiryDate: true,
    composite: true,
    name: nameConfidence === "high",
    nationality: /^[A-Z]{3}$/.test(mrzLine2.slice(10, 13)),
  };`;

content = content.replace(fieldValidationBlock, newBlock);

fs.writeFileSync(file, content);
console.log("Updated mrzParser.ts order");
