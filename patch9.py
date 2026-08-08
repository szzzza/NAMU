import re

with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()

# We want to move "고객 불러오기 (선택)" above "인적사항" and restructure the "인적사항" grid.
# The structure starts at <form id="foreign-job-seeker-form" ...>

new_section = """<div className="mb-6 bg-blue-50/50 dark:bg-blue-900/10 p-4 rounded-xl border border-blue-100 dark:border-blue-800/30">
                    <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">고객 불러오기 (선택)</label>
                    <SearchableSelect
                      options={[{value: '', label: '직접 입력하기'}, ...customers.map(c => ({
                        value: c.id,
                        label: c.name,
                        description: c.contact
                      }))]}
                      value={formData.customerId}
                      onChange={handleCustomerSelect}
                      placeholder="고객 검색..."
                      inputClassName="w-full px-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 shadow-sm text-sm"
                    />
                  </div>

                  {/* 인적사항 */}
                  <section className="space-y-4">
                    <h4 className="text-lg font-bold text-neutral-800 dark:text-white flex items-center gap-2 border-b border-neutral-200 dark:border-neutral-700 pb-2">
                      <User className="text-blue-500" size={20} /> 인적사항
                    </h4>
                    <div className="grid grid-cols-1 md:grid-cols-12 gap-x-5 gap-y-4">
                      {/* 1행: 성명, 성별, 생년월일 */}
                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">성명</label>
                        <input type="text" name="name" required value={formData.name} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>
                      
                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">성별</label>
                        <div className="flex gap-1 p-1 bg-neutral-100 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg h-[42px]">
                          <button
                            type="button"
                            onClick={() => setFormData({ ...formData, gender: 'male' })}
                            className={cn(
                              "flex-1 text-[13px] rounded-md transition-all flex items-center justify-center",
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
                              "flex-1 text-[13px] rounded-md transition-all flex items-center justify-center",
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
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">생년월일</label>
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
                            className="w-full pl-9 pr-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:text-white outline-none text-sm"
                          />
                        </div>
                      </div>

                      {/* 2행: 연락처, 국적 */}
                      <div className="md:col-span-6">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">연락처(휴대폰)</label>
                        <input type="text" name="contact" value={formData.contact} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>

                      <div className="md:col-span-6">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">국적</label>
                        <div className={cn("grid gap-2", (!nationalities.some(n => n.name === (formData.nationality || '')) && formData.nationality !== '') ? "grid-cols-2" : "grid-cols-1")}>
                          <SearchableSelect
                            options={[
                              ...nationalities.map(n => ({ value: n.name, label: n.englishName ? `${n.name}(${n.englishName})` : n.name })),
                              { value: '기타', label: '기타' }
                            ]}
                            value={(nationalities.some(n => n.name === (formData.nationality || ''))) ? (formData.nationality || '') : (formData.nationality ? '기타' : '')}
                            onChange={(val) => {
                              setFormData({ ...formData, nationality: val === '기타' ? '기타' : val });
                            }}
                            placeholder="국적 검색 또는 선택"
                            inputClassName="w-full px-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 shadow-sm text-sm"
                          />
                          {(!nationalities.some(n => n.name === (formData.nationality || '')) && formData.nationality !== '') && (
                            <input 
                              type="text"
                              name="nationality"
                              value={formData.nationality === '기타' ? '' : formData.nationality}
                              onChange={(e) => setFormData({ ...formData, nationality: e.target.value })}
                              placeholder="국적 직접 입력"
                              className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm"
                            />
                          )}
                        </div>
                      </div>
                      
                      {/* 3행: 주소 (테두리로 묶음) */}
                      <div className="md:col-span-12 border border-neutral-200 dark:border-neutral-700 rounded-xl p-4 space-y-4 bg-neutral-50/50 dark:bg-neutral-800/30">
                        <div>
                          <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">거주지 주소</label>
                          <div className="flex gap-2">
                            <input type="text" name="residence" value={formData.residence} onChange={handleInputChange} className="flex-1 px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                            <button
                              type="button"
                              onClick={() => setIsPostcodeOpen(true)}
                              className="shrink-0 px-4 py-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors font-medium text-sm whitespace-nowrap h-[42px]"
                            >
                              주소 검색
                            </button>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">상세주소</label>
                          <input type="text" name="detailedResidence" value={formData.detailedResidence} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                        </div>
                      </div>
                      
                      {/* 4행: 체류자격, 체류기간, TOPIK, KIIP */}
                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">현재 체류자격</label>
                        <input type="text" name="visaType" value={formData.visaType} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>
                      
                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">체류기간</label>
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
                            className="w-full pl-9 pr-3 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:text-white outline-none text-sm"
                          />
                        </div>
                      </div>
                      
                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">한국어능력(TOPIK)</label>
                        <div className="relative">
                          <input type="number" name="topikLevel" min="1" max="6" value={formData.topikLevel} onChange={handleInputChange} className="w-full pl-3 pr-8 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px]">급</span>
                        </div>
                      </div>
                      
                      <div className="md:col-span-3">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">사회통합프로그램(KIIP)</label>
                        <div className="relative">
                          <input type="number" name="kiipLevel" min="0" max="5" value={formData.kiipLevel} onChange={handleInputChange} className="w-full pl-3 pr-10 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                          <span className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px]">단계</span>
                        </div>
                      </div>
                      
                      {/* 5행: 이직사유 */}
                      <div className="md:col-span-12">
                        <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300 mb-1.5">이직사유</label>
                        <input type="text" name="reasonForLeaving" value={formData.reasonForLeaving} onChange={handleInputChange} className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:ring-2 focus:ring-blue-500 dark:bg-neutral-900 dark:text-white text-sm" />
                      </div>
                      
                      {/* 경력사항 */}
                      <div className="md:col-span-12 border border-neutral-200 dark:border-neutral-700 rounded-xl p-4 space-y-4 mt-2">
                        <div className="flex items-center justify-between">
                          <label className="block text-[13px] font-medium text-neutral-700 dark:text-neutral-300">경력사항</label>
                          <button
                            type="button"
                            onClick={addExperience}
                            className="flex items-center gap-1 text-xs bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 px-2 py-1.5 rounded-md hover:bg-blue-100 dark:hover:bg-blue-900/50 transition-colors font-medium border border-blue-100 dark:border-blue-800/50"
                          >
                            <Plus size={14} /> 한 줄 추가
                          </button>
                        </div>
                        
                        {formData.experience.length === 0 ? (
                          <div className="text-center py-6 text-sm text-neutral-500 bg-neutral-50 dark:bg-neutral-800/50 rounded-lg border border-neutral-100 dark:border-neutral-800 border-dashed">등록된 경력사항이 없습니다.</div>
                        ) : (
                          <div className="space-y-3">
                            {formData.experience.map((exp, idx) => (
                              <div key={idx} className="flex flex-col xl:flex-row gap-3 items-start xl:items-center bg-neutral-50 dark:bg-neutral-800/80 p-3 rounded-lg border border-neutral-100 dark:border-neutral-700/80">
                                <div className="flex items-center gap-2 flex-1 w-full xl:w-auto">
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
                                </div>
                                <div className="flex gap-3 w-full xl:w-auto xl:flex-1">
                                  <input 
                                    type="text" 
                                    placeholder="직무" 
                                    value={exp.jobTitle} 
                                    onChange={(e) => handleExperienceChange(idx, 'jobTitle', e.target.value)}
                                    className="w-1/3 px-3 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-blue-500 dark:text-white"
                                  />
                                  <input 
                                    type="text" 
                                    placeholder="회사명" 
                                    value={exp.companyName} 
                                    onChange={(e) => handleExperienceChange(idx, 'companyName', e.target.value)}
                                    className="w-2/3 px-3 py-2.5 text-sm bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-md focus:ring-1 focus:ring-blue-500 dark:text-white"
                                  />
                                </div>
                                <button
                                  type="button"
                                  onClick={() => removeExperience(idx)}
                                  className="p-2 text-neutral-400 hover:text-red-500 hover:bg-red-50 dark:hover:bg-red-900/20 rounded-md transition-colors self-end xl:self-auto"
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

new_section = new_section.replace('`${n.name}(${n.englishName})`', '`${n.name}(${n.englishName})`')

parts = code.split('{/* 현재 근무정보 */}')

if len(parts) == 2:
    part0 = parts[0]
    sub_parts = part0.split('{/* 인적사항 */}')
    if len(sub_parts) == 2:
        # Before {/* 인적사항 */}, there might be some form opening tags
        # Replace the whole section
        # Wait, the sub_parts[0] ends with `<form id="foreign-job-seeker-form" onSubmit={handleSubmit} className="space-y-8">\n                  `
        
        # In the original code, the first part of sub_parts is just the form tag stuff.
        # We want to replace from {/* 인적사항 */} up to {/* 현재 근무정보 */}
        
        # Because we're using split with `{/* 인적사항 */}`, we drop the ` {/* 인적사항 */}` string itself.
        code = sub_parts[0] + new_section + '\n\n                  {/* 현재 근무정보 */}' + parts[1]
        
        with open('src/components/ImmigrationTasksForeigners.tsx', 'w') as f:
            f.write(code)
        print("Patched successfully")
    else:
        print("Failed to find 인적사항")
else:
    print("Failed to find 현재 근무정보")
