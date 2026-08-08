const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

const target = `          ocrData={ocrResult.ocrData}
          customerData={formData}
          onApply={() => {`;

const replacement = `          ocrData={ocrResult.ocrData}
          customerData={formData}
          sourceFile={passportFile}
          onApply={() => {`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync(file, content);
  console.log("Updated TaskList.tsx");
} else {
  console.log("Target string not found in TaskList.tsx");
}
