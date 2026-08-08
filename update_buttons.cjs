const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

const target = `<div className="absolute right-0 top-0 bottom-0 flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => document.getElementById("passport-upload-input")?.click()}
                                className="flex items-center gap-1 px-1 py-1 text-neutral-400 dark:text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 text-[10px] font-medium hover:font-bold transition-all cursor-pointer"
                              >
                                <Plus size={12} /> 여권
                              </button>
                              <button
                                type="button"
                                onClick={() => document.getElementById("arc-upload-input")?.click()}
                                className="flex items-center gap-1 px-1 py-1 text-neutral-400 dark:text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100 text-[10px] font-medium hover:font-bold transition-all cursor-pointer"
                              >
                                <Plus size={12} /> 외국인등록증
                              </button>
                            </div>`;

const replacement = `<div className="absolute right-0 top-0 bottom-0 flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => document.getElementById("passport-upload-input")?.click()}
                                className={\`flex items-center gap-1 px-1 py-1 text-[10px] font-medium hover:font-bold transition-all cursor-pointer \${passportFile ? "text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300" : "text-neutral-400 dark:text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"}\`}
                                aria-pressed={!!passportFile}
                                title={passportFile ? "여권 선택됨" : "여권 선택"}
                              >
                                <Plus size={12} /> 여권
                              </button>
                              <button
                                type="button"
                                onClick={() => document.getElementById("arc-upload-input")?.click()}
                                className={\`flex items-center gap-1 px-1 py-1 text-[10px] font-medium hover:font-bold transition-all cursor-pointer \${alienRegistrationCardFile ? "text-emerald-600 dark:text-emerald-400 hover:text-emerald-700 dark:hover:text-emerald-300" : "text-neutral-400 dark:text-neutral-500 hover:text-neutral-900 dark:hover:text-neutral-100"}\`}
                                aria-pressed={!!alienRegistrationCardFile}
                                title={alienRegistrationCardFile ? "외국인등록증 선택됨" : "외국인등록증 선택"}
                              >
                                <Plus size={12} /> 외국인등록증
                              </button>
                            </div>`;

if (content.includes(target)) {
  content = content.replace(target, replacement);
  fs.writeFileSync(file, content);
  console.log("Successfully updated buttons.");
} else {
  console.log("Target string not found in the file.");
}
