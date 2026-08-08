const fs = require('fs');
const file = 'src/components/document-ocr/ResidenceCardUploadModal.tsx';
let code = fs.readFileSync(file, 'utf8');

// The file has a broken processFile for front, and the PDF logic for front might be missing or broken.
// We should replace from `// Handle front file preview` to `// Handle back file preview`

