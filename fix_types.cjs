const fs = require('fs');
const file = './src/types/pdfMapping.ts';
let content = fs.readFileSync(file, 'utf8');

content = content.replace(
  'export type PdfFieldType = "text" | "text-array" | "table" | "numbered-list" | "erase";',
  'export type PdfFieldType = "text" | "text-array" | "table" | "numbered-list" | "erase" | "check";'
);

fs.writeFileSync(file, content, 'utf8');
