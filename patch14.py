import re

with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()

topik_regex = r'<input type="number" name="topikLevel" min="1" max="6" value=\{formData\.topikLevel\} onChange=\{handleInputChange\} className="w-full pl-3 pr-8 py-2\.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />\s*<span className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-\[13px\]">급</span>'

topik_new = """<select 
                            name="topikLevel" 
                            value={formData.topikLevel} 
                            onChange={handleInputChange} 
                            className="w-full pl-3 pr-8 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm appearance-none"
                          >
                            <option value="">선택</option>
                            <option value="1">1</option>
                            <option value="2">2</option>
                            <option value="3">3</option>
                            <option value="4">4</option>
                            <option value="5">5</option>
                            <option value="6">6</option>
                          </select>
                          <span className="absolute right-8 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px] pointer-events-none">급</span>
                          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" size={16} />"""

kiip_regex = r'<input type="number" name="kiipLevel" min="0" max="5" value=\{formData\.kiipLevel\} onChange=\{handleInputChange\} className="w-full pl-3 pr-10 py-2\.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />\s*<span className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-\[13px\]">단계</span>'

kiip_new = """<select 
                            name="kiipLevel" 
                            value={formData.kiipLevel} 
                            onChange={handleInputChange} 
                            className="w-full pl-3 pr-10 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm appearance-none"
                          >
                            <option value="">선택</option>
                            <option value="1">1</option>
                            <option value="2">2</option>
                            <option value="3">3</option>
                            <option value="4">4</option>
                            <option value="5">5</option>
                          </select>
                          <span className="absolute right-8 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px] pointer-events-none">단계</span>
                          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" size={16} />"""


if re.search(topik_regex, code):
    code = re.sub(topik_regex, topik_new, code)
    print("Topik replaced")
else:
    print("Topik not found")
    
if re.search(kiip_regex, code):
    code = re.sub(kiip_regex, kiip_new, code)
    print("Kiip replaced")
else:
    print("Kiip not found")

with open('src/components/ImmigrationTasksForeigners.tsx', 'w') as f:
    f.write(code)

