const fs = require('fs');
let content = fs.readFileSync('test_passport_issue_date_ocr.ts', 'utf8');
content = `import { extractStrictChnRecoveryCandidate } from "./src/services/ocr/passportOcrService";\n` + content;
fs.writeFileSync('test_passport_issue_date_ocr.ts', content);
