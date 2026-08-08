const fs = require('fs');
const file = 'src/components/document-ocr/OcrReviewModal.tsx';
let content = fs.readFileSync(file, 'utf8');

content = content.replace(
  '      </AnimatePresence>\n  );\n};',
  '      </AnimatePresence>\n    </>\n  );\n};'
);

fs.writeFileSync(file, content);
console.log("Fixed syntax error in OcrReviewModal.tsx again");
