const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let code = fs.readFileSync(file, 'utf8');

code = code.replace(
  /className=\{`flex items-center gap-1 px-1 py-1 text-\[10px\] font-medium hover:font-bold transition-all cursor-pointer \$\{passportFile \? "text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300" : "text-neutral-400 dark:text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"}`\}/g,
  'className={`flex items-center gap-1 px-1.5 py-1 rounded text-[10px] font-medium transition-all cursor-pointer ${passportFile ? "text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-900/30" : "text-neutral-400 dark:text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800"}`}'
);

code = code.replace(
  /className=\{`flex items-center gap-1 px-1 py-1 text-\[10px\] font-medium hover:font-bold transition-all cursor-pointer text-neutral-400 dark:text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100`\}/g,
  'className={`flex items-center gap-1 px-1.5 py-1 rounded text-[10px] font-medium transition-all cursor-pointer text-neutral-400 dark:text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 hover:bg-neutral-100 dark:hover:bg-neutral-800`}'
);

fs.writeFileSync(file, code);
