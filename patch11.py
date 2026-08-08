import re

with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()

topik_pattern = """<div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">한국어능력(TOPIK)</label>
                        <div className="relative">
                          <input type="number" name="topikLevel" min="1" max="6" value={formData.topikLevel} onChange={handleInputChange} className="w-full pl-3 pr-8 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px]">급</span>
                        </div>
                      </div>"""

topik_replacement = """<div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">한국어능력(TOPIK)</label>
                        <div className="relative">
                          <select 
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
                        </div>
                      </div>"""

kiip_pattern = """<div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">사회통합프로그램(KIIP)</label>
                        <div className="relative">
                          <input type="number" name="kiipLevel" min="0" max="5" value={formData.kiipLevel} onChange={handleInputChange} className="w-full pl-3 pr-10 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px]">단계</span>
                        </div>
                      </div>"""

kiip_replacement = """<div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">사회통합프로그램(KIIP)</label>
                        <div className="relative">
                          <select 
                            name="kiipLevel" 
                            value={formData.kiipLevel} 
                            onChange={handleInputChange} 
                            className="w-full pl-3 pr-10 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm appearance-none"
                          >
                            <option value="">선택</option>
                            <option value="0">0</option>
                            <option value="1">1</option>
                            <option value="2">2</option>
                            <option value="3">3</option>
                            <option value="4">4</option>
                            <option value="5">5</option>
                          </select>
                          <span className="absolute right-8 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px] pointer-events-none">단계</span>
                        </div>
                      </div>"""

code = code.replace(topik_pattern, topik_replacement)
code = code.replace(kiip_pattern, kiip_replacement)

with open('src/components/ImmigrationTasksForeigners.tsx', 'w') as f:
    f.write(code)

print("Patched TOPIK/KIIP to select")
