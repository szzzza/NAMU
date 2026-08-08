const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

const target1 = `className="flex items-center gap-1 px-1 py-1 text-blue-600 dark:text-blue-400 hover:text-blue-700 dark:hover:text-blue-300 text-[10px] font-bold transition-colors hover:underline"`;
const replacement1 = `className="flex items-center gap-1 px-1 py-1 text-neutral-400 dark:text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 text-[10px] font-medium hover:font-bold transition-all cursor-pointer"`;

if (content.includes(target1)) {
  content = content.replaceAll(target1, replacement1);
  fs.writeFileSync(file, content);
  console.log("Successfully updated button styles.");
} else {
  console.log("Target string not found in the file.");
}
