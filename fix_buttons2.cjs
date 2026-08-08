const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

const target = `<div className="absolute right-0 top-1/2 -translate-y-1/2 flex items-center gap-1">`;
const replacement = `<div className="absolute right-0 top-0 flex items-center gap-1">`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  
  // also add relative to the label just to be safe
  const targetLabel = '<label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center gap-1.5 flex-wrap w-full min-h-[24px]">';
  const replacementLabel = '<label className="relative text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center gap-1.5 flex-wrap w-full min-h-[24px]">';
  content = content.replace(targetLabel, replacementLabel);
  
  fs.writeFileSync(file, content);
  console.log("Updated button layout top-0");
} else {
  console.log("Not found");
}

