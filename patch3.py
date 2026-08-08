import re

with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()

# Replace all indigo to blue
code = code.replace('indigo-50', 'blue-50')
code = code.replace('indigo-100', 'blue-100')
code = code.replace('indigo-200', 'blue-200')
code = code.replace('indigo-300', 'blue-300')
code = code.replace('indigo-400', 'blue-400')
code = code.replace('indigo-500', 'blue-500')
code = code.replace('indigo-600', 'blue-600')
code = code.replace('indigo-700', 'blue-700')
code = code.replace('indigo-800', 'blue-800')
code = code.replace('indigo-900', 'blue-900')


new_section = """<section className="space-y-4">
                    <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
                      <User className="text-blue-500" size={20} /> 인적사항
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
                      <div className="md:col-span-12">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">고객 불러오기 (선택)</label>
                        <SearchableSelect
                          options={[{value: '', label: '직접 입력하기'}, ...customers.map(c => ({
                            value: c.id,
                            label: c.name,
                            description: c.contact
                          }))]}
                          value={formData.customerId}
                          onChange={handleCustomerSelect}
                          placeholder="고객 검색..."
                          inputClassName="w-full p-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 shadow-sm"
                        />
                      </div>
                      
                      <div className="md:col-span-4">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">성명</label>
                        <input type="text" name="name" required value={formData.name} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      
                      <div className="md:col-span-4">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">생년월일</label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
                          <DatePicker
                            selected={parseDate(formData.birthDate)}
                            onChange={(date) => setFormData({ ...formData, birthDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                            dateFormat="yyyy-MM-dd"
                            locale="ko"
                            placeholderText="YYYY-MM-DD"
                            showYearDropdown
                            showMonthDropdown
                            dropdownMode="select"
                            yearDropdownItemNumber={100}
                            scrollableYearDropdown
                            className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 dark:text-white outline-none"
                          />
                        </div>
                      </div>

                      <div className="md:col-span-4">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">성별</label>
                        <div className="flex gap-2 p-1 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl h-[46px]">
                          <button
                            type="button"
                            onClick={() => setFormData({ ...formData, gender: 'male' })}
                            className={cn(
                              "flex-1 text-sm rounded-lg transition-all",
                              formData.gender === 'male' 
                                ? "font-bold bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm" 
                                : "font-medium text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                            )}
                          >
                            남성
                          </button>
                          <button
                            type="button"
                            onClick={() => setFormData({ ...formData, gender: 'female' })}
                            className={cn(
                              "flex-1 text-sm rounded-lg transition-all",
                              formData.gender === 'female' 
                                ? "font-bold bg-white dark:bg-neutral-700 text-blue-600 dark:text-blue-400 shadow-sm" 
                                : "font-medium text-neutral-500 dark:text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200"
                            )}
                          >
                            여성
                          </button>
                        </div>
                      </div>

                      <div className="md:col-span-6">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">연락처(휴대폰)</label>
                        <input type="text" name="contact" value={formData.contact} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>

                      <div className="md:col-span-6">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">국적</label>
                        <div className={cn("grid gap-2", (!nationalities.some(n => n.name === (formData.nationality || '')) && formData.nationality !== '') ? "grid-cols-2" : "grid-cols-1")}>
                          <SearchableSelect
                            options={[
                              ...nationalities.map(n => ({ value: n.name, label: n.englishName ? f"{n.name}({n.englishName})" : n.name })),
                              { value: '기타', label: '기타' }
                            ]}
                            value={(nationalities.some(n => n.name === (formData.nationality || ''))) ? (formData.nationality || '') : (formData.nationality ? '기타' : '')}
                            onChange={(val) => {
                              setFormData({ ...formData, nationality: val === '기타' ? '기타' : val });
                            }}
                            placeholder="국적 검색 또는 선택"
                            inputClassName="w-full p-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 shadow-sm"
                          />
                          {(!nationalities.some(n => n.name === (formData.nationality || '')) && formData.nationality !== '') && (
                            <input 
                              type="text"
                              name="nationality"
                              value={formData.nationality === '기타' ? '' : formData.nationality}
                              onChange={(e) => setFormData({ ...formData, nationality: e.target.value })}
                              placeholder="국적 직접 입력"
                              className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white"
                            />
                          )}
                        </div>
                      </div>
                      
                      <div className="md:col-span-8">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">거주지 주소</label>
                        <div className="flex gap-2">
                          <input type="text" name="residence" value={formData.residence} onChange={handleInputChange} className="flex-1 px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                          <button
                            type="button"
                            onClick={() => setIsPostcodeOpen(true)}
                            className="px-4 py-2.5 bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 rounded-xl hover:bg-neutral-200 dark:hover:bg-neutral-700 transition-colors font-medium whitespace-nowrap"
                          >
                            주소 검색
                          </button>
                        </div>
                      </div>

                      <div className="md:col-span-4">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">상세주소</label>
                        <input type="text" name="detailedResidence" value={formData.detailedResidence} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      
                      <div className="md:col-span-3">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">현재 체류자격</label>
                        <input type="text" name="visaType" value={formData.visaType} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      
                      <div className="md:col-span-3">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">체류기간</label>
                        <div className="relative">
                          <Calendar className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-400 z-10" size={16} />
                          <DatePicker
                            selected={parseDate(formData.visaExpiryDate)}
                            onChange={(date) => setFormData({ ...formData, visaExpiryDate: date ? format(date, 'yyyy-MM-dd') : '' })}
                            dateFormat="yyyy-MM-dd"
                            locale="ko"
                            placeholderText="만료일 선택"
                            showYearDropdown
                            showMonthDropdown
                            dropdownMode="select"
                            yearDropdownItemNumber={10}
                            scrollableYearDropdown
                            className="w-full pl-10 pr-4 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 dark:text-white outline-none"
                          />
                        </div>
                      </div>
                      
                      <div className="md:col-span-3">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">한국어능력(TOPIK)</label>
                        <div className="flex items-center gap-2">
                          <input type="number" name="topikLevel" min="1" max="6" value={formData.topikLevel} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                          <span className="text-neutral-500 font-medium shrink-0">급</span>
                        </div>
                      </div>
                      
                      <div className="md:col-span-3">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">사회통합프로그램(KIIP)</label>
                        <div className="flex items-center gap-2">
                          <input type="number" name="kiipLevel" min="0" max="5" value={formData.kiipLevel} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                          <span className="text-neutral-500 font-medium shrink-0">단계</span>
                        </div>
                      </div>
                      
                      <div className="md:col-span-12">
                        <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300 mb-1">이직사유</label>
                        <input type="text" name="reasonForLeaving" value={formData.reasonForLeaving} onChange={handleInputChange} className="w-full px-4 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-xl focus:ring-2 focus:ring-blue-500 dark:bg-neutral-800 dark:text-white" />
                      </div>
                      
                      <div className="md:col-span-12 border border-neutral-200 dark:border-neutral-700 rounded-xl p-4 space-y-4">
                        <div className="flex items-center justify-between">
                          <label className="block text-sm font-medium text-neutral-700 dark:text-neutral-300">경력사항</label>
                          <button
                            type="button"
                            onClick={addExperience}
                            className="flex items-center gap-1 text-xs bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 px-2 py-1 rounded-md hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors"
                          >
                            <Plus size={14} /> 추가
                          </button>
                        </div>
                        
                        {formData.experience.length === 0 ? (
                          <div className="text-center py-4 text-sm text-neutral-500">등록된 경력사항이 없습니다.</div>
                        ) : (
                          <div className="space-y-3">
                            {formData.experience.map((exp, idx) => (
                              <div key={idx} className="flex flex-col sm:flex-row gap-3 items-start sm:items-center bg-neutral-50 dark:bg-neutral-800 p-3 rounded-lg border border-neutral-100 dark:border-neutral-700">
                                <div className="flex items-center gap-2 flex-1 w-full sm:w-auto">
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
                                      className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-blue-500 dark:text-white outline-none"
                                    />
                                  </div>
                                  <span className="text-neutral-400">~</span>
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
                                      className="w-full px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-blue-500 dark:text-white outline-none"
                                    />
                                  </div>
                                </div>
                                <div className="flex gap-3 w-full sm:w-auto sm:flex-1">
                                  <input 
                                    type="text" 
                                    placeholder="직무" 
                                    value={exp.jobTitle} 
                                    onChange={(e) => handleExperienceChange(idx, 'jobTitle', e.target.value)}
                                    className="w-1/3 px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-blue-500 dark:text-white"
                                  />
                                  <input 
                                    type="text" 
                                    placeholder="회사명" 
                                    value={exp.companyName} 
                                    onChange={(e) => handleExperienceChange(idx, 'companyName', e.target.value)}
                                    className="w-2/3 px-3 py-2 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-blue-500 dark:text-white"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removeExperience(idx)}
                                  className="p-2 text-neutral-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-md transition-colors"
                                >
                                  <Trash2 size={16} />
                                </button>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </section>"""

# Fix template literals for nationality
new_section = new_section.replace('f"{n.name}({n.englishName})"', '`${n.name}(${n.englishName})`')

# Replace the first section
pattern = r'<section className="space-y-4">\s*<h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">\s*<User className="text-blue-500" size={20} /> 인적사항\s*</h4>\s*<div className="grid grid-cols-1 md:grid-cols-2 gap-5">.*?</section>'

import re
code = re.sub(pattern, new_section, code, flags=re.DOTALL)

# Add postcode modal at the end of AnimatePresence
postcode_modal = """
      <AnimatePresence>
        {isPostcodeOpen && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/50">
            <motion.div
              initial={{ opacity: 0, scale: 0.95 }}
              animate={{ opacity: 1, scale: 1 }}
              exit={{ opacity: 0, scale: 0.95 }}
              className="bg-white dark:bg-neutral-900 rounded-xl shadow-xl w-full max-w-md overflow-hidden relative"
            >
              <div className="flex justify-between items-center p-4 border-b border-neutral-100 dark:border-neutral-800">
                <h3 className="font-bold">주소 검색</h3>
                <button
                  type="button"
                  onClick={() => setIsPostcodeOpen(false)}
                  className="p-1 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-full transition-colors"
                >
                  <X size={20} />
                </button>
              </div>
              <div className="h-[400px]">
                <DaumPostcodeEmbed onComplete={handlePostcodeComplete} />
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
"""

code = code.replace("    </div>\n  );\n}\n", postcode_modal + "\n    </div>\n  );\n}\n")

with open('src/components/ImmigrationTasksForeigners.tsx', 'w') as f:
    f.write(code)

