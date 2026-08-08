const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

content = content.replace(
  'const baseDocName = documentType === "passport" ? "여권 사본" : "외국인등록증";',
  'const baseDocName = docName || (documentType === "passport" ? "여권 사본" : "외국인등록증");'
);

fs.writeFileSync(file, content);
console.log("Patched uploadAsLatestDocument");
