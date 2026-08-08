const fs = require('fs');
const file = 'src/utils/mrzParser.ts';
let content = fs.readFileSync(file, 'utf8');

content = content.replace(
  'const compositePart = passportNoRaw + passportNoCheck + birthDateRaw + birthDateCheck + personalNoRaw + personalNoCheck;',
  'const compositePart = passportNoRaw + passportNoCheck + birthDateRaw + birthDateCheck + expiryDateRaw + expiryDateCheck + personalNoRaw + personalNoCheck;'
);

fs.writeFileSync(file, content);
console.log("Updated mrzParser.ts compositePart");
