const fs = require('fs');
const file = 'src/components/document-ocr/OcrReviewModal.tsx';
let content = fs.readFileSync(file, 'utf8');

// I'll wrap the return statement's content in a React fragment.
content = content.replace(
  '  return (\n    <AnimatePresence>',
  '  return (\n    <>\n    <AnimatePresence>'
);

content = content.replace(
  '      </AnimatePresence>\n  );\n};',
  '      </AnimatePresence>\n    </>\n  );\n};'
);

fs.writeFileSync(file, content);
console.log("Fixed syntax error in OcrReviewModal.tsx");
