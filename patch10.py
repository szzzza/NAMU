import re

with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()

# Replace the experience date section
old_date_section = """                                <div className="flex items-center gap-2 flex-1 w-full xl:w-auto">
                                  <div className="relative flex-1">
                                    <DatePicker
                                      selected={parseDate(exp.startDate)}
                                      onChange={(date) => handleExperienceChange(idx, 'startDate', date ? format(date, 'yyyy-MM-dd') : '')}
                                      dateFormat="yyyy-MM-dd"
                                      locale="ko"
                                      placeholderText="근무시작"
                                      showYearDropdown
                                      showMonthDropdown
                                      dropdownMode="select"
                                      className="w-full px-3 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-blue-500 dark:text-white outline-none"
                                    />
                                  </div>
                                  <span className="text-neutral-400 text-sm">~</span>
                                  <div className="relative flex-1">
                                    <DatePicker
                                      selected={parseDate(exp.endDate)}
                                      onChange={(date) => handleExperienceChange(idx, 'endDate', date ? format(date, 'yyyy-MM-dd') : '')}
                                      dateFormat="yyyy-MM-dd"
                                      locale="ko"
                                      placeholderText="근무종료"
                                      showYearDropdown
                                      showMonthDropdown
                                      dropdownMode="select"
                                      className="w-full px-3 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-blue-500 dark:text-white outline-none"
                                    />
                                  </div>
                                </div>"""

new_date_section = """                                <div className="flex items-center gap-2 shrink-0">
                                  <div className="relative w-[115px]">
                                    <DatePicker
                                      selected={parseDate(exp.startDate)}
                                      onChange={(date) => handleExperienceChange(idx, 'startDate', date ? format(date, 'yyyy-MM-dd') : '')}
                                      dateFormat="yyyy-MM-dd"
                                      locale="ko"
                                      placeholderText="근무시작"
                                      showYearDropdown
                                      showMonthDropdown
                                      dropdownMode="select"
                                      className="w-full px-3 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-blue-500 dark:text-white outline-none text-center"
                                    />
                                  </div>
                                  <span className="text-neutral-400 text-sm">~</span>
                                  <div className="relative w-[115px]">
                                    <DatePicker
                                      selected={parseDate(exp.endDate)}
                                      onChange={(date) => handleExperienceChange(idx, 'endDate', date ? format(date, 'yyyy-MM-dd') : '')}
                                      dateFormat="yyyy-MM-dd"
                                      locale="ko"
                                      placeholderText="근무종료"
                                      showYearDropdown
                                      showMonthDropdown
                                      dropdownMode="select"
                                      className="w-full px-3 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-blue-500 dark:text-white outline-none text-center"
                                    />
                                  </div>
                                </div>"""

if old_date_section in code:
    code = code.replace(old_date_section, new_date_section)
    with open('src/components/ImmigrationTasksForeigners.tsx', 'w') as f:
        f.write(code)
    print("Patched successfully")
else:
    print("Could not find the section")

