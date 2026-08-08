const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

content = content.replace(
  'docName?: string',
  'docName?: string,\n    skipOcrModal?: boolean'
);

content = content.replace(
  'if (documentType === "passport" || documentType === "alien_registration_card") {',
  'if (!skipOcrModal && (documentType === "passport" || documentType === "alien_registration_card")) {'
);

fs.writeFileSync(file, content);
console.log("Patched skipOcrModal in uploadAsLatestDocument");
