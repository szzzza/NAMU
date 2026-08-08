const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

// Replace arc-upload-input
const targetInput = `<input
                          type="file"
                          id="arc-upload-input"
                          accept="image/jpeg, image/png, image/webp"
                          className="hidden"
                          onChange={(e) => {
                            if (e.target.files && e.target.files[0]) {
                              setAlienRegistrationCardFile(e.target.files[0]);
                            }
                            e.target.value = "";
                          }}
                        />`;

if (content.includes(targetInput)) {
  content = content.replace(targetInput, "");
  console.log("Removed arc-upload-input");
} else {
  console.log("Could not find arc-upload-input");
}

// Replace preview
const targetPreview = `{alienRegistrationCardFile && (
                              <div className="flex items-center justify-between p-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-sm">
                                <div className="flex items-center gap-2 overflow-hidden">
                                  <FileText size={14} className="text-blue-500 shrink-0" />
                                  <span className="text-xs text-neutral-700 dark:text-neutral-200 truncate max-w-[200px] font-medium">
                                    외국인등록증: {alienRegistrationCardFile.name}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => document.getElementById("arc-upload-input")?.click()}
                                    className="text-[11px] font-bold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors"
                                  >
                                    변경
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setAlienRegistrationCardFile(null)}
                                    className="text-[11px] font-bold text-red-500 hover:text-red-600 dark:text-red-400 dark:hover:text-red-300 transition-colors"
                                  >
                                    삭제
                                  </button>
                                </div>
                              </div>
                            )}`;

if (content.includes(targetPreview)) {
  content = content.replace(targetPreview, "");
  console.log("Removed preview");
} else {
  console.log("Could not find preview");
}

// Replace the `(passportFile || alienRegistrationCardFile)` to just `passportFile`
content = content.replace('{(passportFile || alienRegistrationCardFile) && (', '{passportFile && (');

fs.writeFileSync(file, content);
