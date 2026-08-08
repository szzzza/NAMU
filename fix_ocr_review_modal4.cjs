const fs = require('fs');
const file = 'src/components/document-ocr/OcrReviewModal.tsx';
let content = fs.readFileSync(file, 'utf8');

// just find the last </AnimatePresence> and replace the whole tail.
const pos = content.lastIndexOf('</AnimatePresence>');
content = content.substring(0, pos) + '</AnimatePresence>\n    </>\n  );\n};\n';

fs.writeFileSync(file, content);
console.log("Fixed syntax error finally");
