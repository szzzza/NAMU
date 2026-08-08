const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

const import1 = `import { processPassportOcr } from "../services/ocr/passportOcrService";`;
const newImport1 = `import { processPassportOcr } from "../services/ocr/passportOcrService";
import { processAlienCardOcr } from "../services/ocr/alienCardOcrService";`;
content = content.replace(import1, newImport1);

const import2 = `import { OcrReviewModal } from "./document-ocr/OcrReviewModal";`;
const newImport2 = `import { OcrReviewModal } from "./document-ocr/OcrReviewModal";
import { ResidenceCardUploadModal } from "./document-ocr/ResidenceCardUploadModal";`;
content = content.replace(import2, newImport2);

fs.writeFileSync(file, content);
console.log("Patched imports");
