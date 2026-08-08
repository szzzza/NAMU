const fs = require('fs');
const file = 'src/components/AdminSettings.tsx';
let content = fs.readFileSync(file, 'utf8');

// 1. Update setNationalityFormData in handleOpenNationalityModal
content = content.replace(
  'setNationalityFormData({\n        name: nationality.name,\n        englishName: nationality.englishName,\n      });',
  'setNationalityFormData({\n        name: nationality.name,\n        englishName: nationality.englishName,\n        mrzCode: nationality.mrzCode,\n      });'
);

content = content.replace(
  'setNationalityFormData({ name: "", englishName: "" });',
  'setNationalityFormData({ name: "", englishName: "", mrzCode: "" });'
);

// 2. Add MRZ 코드 column in table
content = content.replace(
  '<th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap">\n                                        영문명\n                                      </th>',
  '<th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap">\n                                        영문명\n                                      </th>\n                                      <th className="py-4 px-4 text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider whitespace-nowrap">\n                                        MRZ 코드\n                                      </th>'
);

content = content.replace(
  '<td className="py-5 px-4 text-sm font-medium dark:text-white whitespace-nowrap">\n                                          {nationality.englishName}\n                                        </td>',
  '<td className="py-5 px-4 text-sm font-medium dark:text-white whitespace-nowrap">\n                                          {nationality.englishName}\n                                        </td>\n                                        <td className="py-5 px-4 text-sm font-medium dark:text-white whitespace-nowrap">\n                                          {nationality.mrzCode || <span className="text-neutral-400 italic">미설정</span>}\n                                        </td>'
);

content = content.replace(
  'colSpan={3}',
  'colSpan={4}'
);

// 3. Update the Modal to add MRZ Code field
const mrzField = `                  <div className="space-y-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                      MRZ/ICAO 코드 <span className="text-xs font-normal text-neutral-400 ml-2">(선택, 3자리 알파벳)</span>
                    </label>
                    <input
                      maxLength={3}
                      className="w-full p-4 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white transition-shadow uppercase placeholder:normal-case"
                      placeholder="예: CHN, VNM"
                      value={nationalityFormData.mrzCode || ""}
                      onChange={(e) => {
                        const val = e.target.value.replace(/[^a-zA-Z]/g, '').toUpperCase();
                        setNationalityFormData({
                          ...nationalityFormData,
                          mrzCode: val,
                        });
                      }}
                    />
                  </div>`;

// Find where to insert this: right after englishName field.
const englishNameField = `                  <div className="space-y-2">
                    <label className="text-sm font-bold text-neutral-700 dark:text-neutral-300">
                      영문명
                    </label>
                    <input
                      className="w-full p-4 bg-neutral-50 dark:bg-neutral-800 border-none rounded-2xl focus:ring-2 focus:ring-blue-500 outline-none dark:text-white transition-shadow"
                      value={nationalityFormData.englishName || ""}
                      onChange={(e) =>
                        setNationalityFormData({
                          ...nationalityFormData,
                          englishName: e.target.value,
                        })
                      }
                    />
                  </div>`;

content = content.replace(englishNameField, englishNameField + '\\n' + mrzField);

fs.writeFileSync(file, content);
console.log("Updated AdminSettings.tsx");
