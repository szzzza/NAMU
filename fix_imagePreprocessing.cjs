const fs = require("fs");
const path = require("path");
const file = path.join(__dirname, "src/services/ocr/imagePreprocessing.ts");
let content = fs.readFileSync(file, "utf8");
content = content.replace(/URL\.createObjectURL\(\(blob1\)\);/g, 'URL.createObjectURL(blob1);');
content = content.replace(/blob1 = await new Promise\(\(res, rej\)/g, 'blob1 = await new Promise<Blob>((res, rej)');
content = content.replace(/blob2 = await new Promise\(\(res, rej\)/g, 'blob2 = await new Promise<Blob>((res, rej)');
fs.writeFileSync(file, content);
