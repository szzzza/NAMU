const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

content = content.replace(
  'const id = await uploadAsLatestDocument(frontFile, "alien_registration_card", "외국인등록증_앞면");',
  'const id = await uploadAsLatestDocument(frontFile, "alien_registration_card", "외국인등록증_앞면", true);'
);

content = content.replace(
  'const id = await uploadAsLatestDocument(backFile, "alien_registration_card", "외국인등록증_뒷면");',
  'const id = await uploadAsLatestDocument(backFile, "alien_registration_card", "외국인등록증_뒷면", true);'
);

fs.writeFileSync(file, content);
console.log("Patched handleResidenceCardSave 2");
