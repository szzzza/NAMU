const fs = require('fs');
const file = 'src/utils/ocrFieldNormalizer.ts';
let content = fs.readFileSync(file, 'utf8');

// 1. Name
content = content.replace(
  '      confidence: (ocrName && validations.composite !== false) ? "high" : "low",\n      shouldApply: !!ocrName && curName !== ocrName && validations.composite !== false,',
  '      confidence: ocrData.fieldConfidence?.name || ((ocrName && validations.composite !== false) ? "high" : "low"),\n      shouldApply: !!ocrName && curName !== ocrName && (ocrData.fieldConfidence?.name === "high" || (!ocrData.fieldConfidence && validations.composite !== false)),'
);

// 3. Nationality
content = content.replace(
  '      confidence: (ocrNat && validations.composite !== false) ? "high" : "low",\n      shouldApply: !!ocrNat && curNat !== ocrNat && validations.composite !== false,',
  '      confidence: ocrData.fieldConfidence?.nationality || ((ocrNat && validations.composite !== false) ? "high" : "low"),\n      shouldApply: !!ocrNat && curNat !== ocrNat && (ocrData.fieldConfidence?.nationality === "high" || (!ocrData.fieldConfidence && validations.composite !== false)),'
);

fs.writeFileSync(file, content);
console.log("Updated ocrFieldNormalizer.ts");
