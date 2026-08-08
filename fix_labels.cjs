const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

content = content.replace(
  '<label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center gap-1.5 flex-wrap w-full">',
  '<label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center gap-1.5 flex-wrap w-full min-h-[24px]">'
);

content = content.replace(
  '<label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">\n                          고객 연락처\n                        </label>',
  '<label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center min-h-[24px]">\n                          고객 연락처\n                        </label>'
);

content = content.replace(
  '<label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">\n                          고객 이메일\n                        </label>',
  '<label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center min-h-[24px]">\n                          고객 이메일\n                        </label>'
);

content = content.replace(
  '<label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">\n                          생년월일\n                        </label>',
  '<label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center min-h-[24px]">\n                          생년월일\n                        </label>'
);

content = content.replace(
  '<label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">\n                          성별\n                        </label>',
  '<label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center min-h-[24px]">\n                          성별\n                        </label>'
);

content = content.replace(
  '<label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">\n                          계좌정보 (은행 / 계좌번호)\n                        </label>',
  '<label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center min-h-[24px]">\n                          계좌정보 (은행 / 계좌번호)\n                        </label>'
);

fs.writeFileSync(file, content);
console.log("Updated labels");
