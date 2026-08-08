const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

const target = `<div className="absolute right-0 top-0 flex items-center gap-1">`;
const replacement = `<div className="absolute right-0 top-0 bottom-0 flex items-center gap-1">`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync(file, content);
  console.log("Updated button layout top-bottom-0");
} else {
  console.log("Not found");
}
