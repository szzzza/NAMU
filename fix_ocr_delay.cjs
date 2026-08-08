const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

const target = `    setOcrStep("문서 원본 이미지 로딩 중...");

    try {`;

const replacement = `    setOcrStep("문서 원본 이미지 로딩 중...");

    // Yield to allow React to render the progress modal before blocking
    await new Promise(resolve => setTimeout(resolve, 50));

    try {`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync(file, content);
  console.log("Successfully injected delay before OCR.");
} else {
  console.log("Target string not found in the file.");
}
