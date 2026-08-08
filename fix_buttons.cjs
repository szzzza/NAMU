const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

const target = `                          {formData.customerType === "foreigner" && !isReadOnly && (
                            <div className="flex items-center gap-2 ml-auto">`;

const replacement = `                          {formData.customerType === "foreigner" && !isReadOnly && (
                            <div className="absolute right-0 top-1/2 -translate-y-1/2 flex items-center gap-1">`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync(file, content);
  console.log("Updated button layout");
} else {
  console.log("Not found");
}

