const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

content = content.replace(/hasAlienRegistrationCardFiles \?/g, '!!customerDocs.alien_registration_card ?');
fs.writeFileSync(file, content);
console.log("Patched hasAlienRegistrationCardFiles");
