const fs = require('fs');
const file = 'src/utils/mrzParser.ts';
let content = fs.readFileSync(file, 'utf8');

content = content.replace(
  '  fieldValidation: Record<string, boolean>;\n}',
  '  fieldValidation: Record<string, boolean>;\n  fieldConfidence?: Record<string, "high" | "medium" | "low">;\n}'
);

fs.writeFileSync(file, content);
console.log("Updated ParsedMrz interface");
