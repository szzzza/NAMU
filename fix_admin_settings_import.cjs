const fs = require('fs');
const file = 'src/components/AdminSettings.tsx';
let content = fs.readFileSync(file, 'utf8');

content = content.replace(
  '        } else if (target === "nationalities") {\n          setColumnMapping({\n            name: "국적명",\n            englishName: "영문명",\n          });',
  '        } else if (target === "nationalities") {\n          setColumnMapping({\n            name: "국적명",\n            englishName: "영문명",\n            mrzCode: "MRZ코드",\n          });'
);

fs.writeFileSync(file, content);
console.log("Updated import column mappings");
