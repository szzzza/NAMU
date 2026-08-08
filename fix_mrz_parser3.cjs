const fs = require('fs');
const file = 'src/utils/mrzParser.ts';
let content = fs.readFileSync(file, 'utf8');

// just remove fieldValidation definition and put it after name block
const toRemove = `  const fieldValidation: Record<string, boolean> = {
    passportNumber: true,
    birthDate: true,
    passportExpiryDate: true,
    composite: true,
    name: nameConfidence === "high",
    nationality: /^[A-Z]{3}$/.test(mrzLine2.slice(10, 13)),
  };`;

content = content.replace(toRemove, "");

const target = `  const { surname, givenNames, fullName, confidence: nameConfidence } = repairNameField(rawNameBlock);`;
content = content.replace(target, target + "\n\n" + toRemove);

fs.writeFileSync(file, content);
console.log("Updated mrzParser.ts order part 3");
