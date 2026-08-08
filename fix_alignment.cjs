const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

const startText = '<div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">';
const endText = `                      <div className="space-y-1.5">
                        <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">
                          고객 연락처
                        </label>`;
                        
const startIndex = content.indexOf(startText);
const endIndex = content.indexOf(endText, startIndex);

if (startIndex !== -1 && endIndex !== -1) {
  let block = content.substring(startIndex, endIndex);
  console.log(block);
} else {
  console.log("Could not find start or end index.");
}
