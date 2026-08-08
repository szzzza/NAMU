const fs = require('fs');
const file = 'src/components/AdminSettings.tsx';
let content = fs.readFileSync(file, 'utf8');

content = content.replace(
  '        국적명: n.name,\n        영문명: n.englishName || "",',
  '        국적명: n.name,\n        영문명: n.englishName || "",\n        MRZ코드: n.mrzCode || "",'
);

fs.writeFileSync(file, content);
console.log("Updated handleExport in AdminSettings.tsx");
