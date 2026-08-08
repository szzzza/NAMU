const fs = require('fs');
const file = 'src/components/TaskList.tsx';
let content = fs.readFileSync(file, 'utf8');

const startText = '<div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">';
const endText = `                      <div className="space-y-1.5">
                        <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1">
                          고객 연락처
                        </label>`;
                        
const startIndex = content.indexOf(startText);
const endIndex = content.indexOf(endText, startIndex);

if (startIndex !== -1 && endIndex !== -1) {
  const replacement = `<div className="grid grid-cols-1 md:grid-cols-2 gap-x-8 gap-y-5">
                      <div className="space-y-1.5 relative">
                        <label className="text-[11px] font-bold text-neutral-400 dark:text-neutral-500 uppercase tracking-wider ml-1 flex items-center gap-1.5 flex-wrap w-full">
                          <span>고객명</span>
                          {formData.customerType === "foreigner" && !isReadOnly && (
                            <div className="flex items-center gap-2 ml-auto">
                              <button
                                type="button"
                                onClick={() => document.getElementById("passport-upload-input")?.click()}
                                className="flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 rounded-lg text-[10px] font-bold hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors shadow-sm"
                              >
                                <Plus size={12} /> 여권
                              </button>
                              <button
                                type="button"
                                onClick={() => document.getElementById("arc-upload-input")?.click()}
                                className="flex items-center gap-1 px-2.5 py-1 bg-white dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300 border border-neutral-200 dark:border-neutral-700 rounded-lg text-[10px] font-bold hover:bg-neutral-50 dark:hover:bg-neutral-700 transition-colors shadow-sm"
                              >
                                <Plus size={12} /> 외국인등록증
                              </button>
                            </div>
                          )}
                          {formData.customerId && (
                            <>
                              <span className="text-[9px] text-emerald-600 bg-emerald-50 dark:text-emerald-400 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 px-1.5 py-0.5 rounded font-bold shrink-0">
                                기존 고객 연결됨
                              </span>
                              <button
                                type="button"
                                onClick={() => {
                                  setFormData(prev => ({
                                    ...prev,
                                    customerId: undefined,
                                  }));
                                  setIsNewCustomerSelected(false);
                                  setCustomerCandidates([]);
                                  setToast({ message: "고객 연결이 해제되었습니다. 새로운 검색이 가능합니다.", type: "info" });
                                }}
                                className="text-[9px] text-red-600 bg-red-50 dark:text-red-400 dark:bg-red-950/40 border border-red-200 dark:border-red-800 px-1.5 py-0.5 rounded font-bold shrink-0 hover:bg-red-100 dark:hover:bg-red-900 transition-colors"
                              >
                                연결 해제
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setFormData(prev => ({
                                    ...prev,
                                    customerId: undefined,
                                  }));
                                  setIsNewCustomerSelected(false);
                                  setCustomerCandidates([]);
                                  setToast({ message: "다른 고객을 찾기 위해 검색을 재시작합니다.", type: "info" });
                                }}
                                className="text-[9px] text-blue-600 bg-blue-50 dark:text-blue-400 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-800 px-1.5 py-0.5 rounded font-bold shrink-0 hover:bg-blue-100 dark:hover:bg-blue-900 transition-colors"
                              >
                                다른 고객 찾기
                              </button>
                            </>
                          )}
                        </label>
                        <div className="relative">
                          <User
                            className="absolute left-3 top-1/2 -translate-y-1/2 text-neutral-300 dark:text-neutral-600"
                            size={16}
                          />
                          <input
                            required
                            type="text"
                            disabled={formData.isDeleted || isReadOnly}
                            className="w-full pl-10 pr-4 py-3 bg-neutral-50 dark:bg-neutral-800 border border-neutral-100 dark:border-neutral-700 rounded-2xl focus:ring-2 focus:ring-blue-500 focus:bg-white dark:focus:bg-neutral-800 outline-none transition-all dark:text-white disabled:opacity-70"
                            placeholder=""
                            value={formData.customerName || ""}
                            onChange={(e) =>
                              setFormData({
                                ...formData,
                                customerName: e.target.value,
                              })
                            }
                          />
                        </div>
                        {loading && formData.customerName && formData.customerBirthDate && (
                          <div className="absolute z-50 left-0 right-0 mt-2 p-3 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl shadow-xl flex items-center gap-2 text-xs text-neutral-500 dark:text-neutral-400 font-medium">
                            <div className="w-3.5 h-3.5 border-2 border-blue-500 border-t-transparent rounded-full animate-spin" />
                            <span>고객정보를 불러오는 중입니다.</span>
                          </div>
                        )}

                        {customerCandidates.length > 1 && !isNewCustomerSelected && (
                          <div className="absolute z-50 left-0 right-0 mt-2 p-4 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-2xl shadow-xl space-y-3">
                            <p className="text-[11px] font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1.5 leading-snug">
                              <AlertCircle size={14} className="shrink-0" />
                              동일한 이름과 생년월일을 가진 고객이 {customerCandidates.length}명 검색되었습니다. 대상을 선택해 주세요:
                            </p>
                            <div className="max-h-48 overflow-y-auto space-y-2 pr-1">
                              {customerCandidates.map((cand) => (
                                <button
                                  key={cand.id}
                                  type="button"
                                  onClick={() => handleSelectCandidate(cand)}
                                  className="w-full flex items-center justify-between p-2.5 text-left text-xs rounded-xl bg-neutral-50 hover:bg-neutral-100 dark:bg-neutral-900/60 dark:hover:bg-neutral-900 border border-neutral-100 dark:border-neutral-800 transition-colors"
                                >
                                  <div>
                                    <span className="font-bold text-neutral-800 dark:text-neutral-200">{cand.name}</span>
                                    <span className="ml-2 text-neutral-400">{cand.birthDate}</span>
                                    {cand.nationality && (
                                      <span className="ml-2 px-1.5 py-0.5 bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-400 rounded-md font-medium text-[10px]">
                                        {cand.nationality}
                                      </span>
                                    )}
                                    {cand.contact && (
                                      <span className="ml-2 px-1.5 py-0.5 bg-neutral-100 dark:bg-neutral-900 text-neutral-500 dark:text-neutral-400 rounded-md font-medium text-[10px] border border-neutral-200 dark:border-neutral-800">
                                        {maskContact(cand.contact)}
                                      </span>
                                    )}
                                  </div>
                                  <span className="text-[10px] text-blue-600 dark:text-blue-400 font-bold hover:underline">
                                    연결하기 →
                                  </span>
                                </button>
                              ))}
                            </div>
                            <div className="flex justify-end pt-1">
                              <button
                                type="button"
                                onClick={handleSelectNewCustomer}
                                className="px-3 py-1.5 text-xs font-bold text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 rounded-lg transition-colors"
                              >
                                새로운 고객으로 등록
                              </button>
                            </div>
                          </div>
                        )}

                        {/* Hidden inputs */}
                        <input
                          type="file"
                          id="passport-upload-input"
                          accept="image/jpeg, image/png, image/webp"
                          className="hidden"
                          onChange={(e) => {
                            if (e.target.files && e.target.files[0]) {
                              setPassportFile(e.target.files[0]);
                            }
                            e.target.value = "";
                          }}
                        />
                        <input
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
                        />

                        {(passportFile || alienRegistrationCardFile) && (
                          <div className="mt-2 flex flex-col gap-2">
                            {passportFile && (
                              <div className="flex items-center justify-between p-2.5 bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-sm">
                                <div className="flex items-center gap-2 overflow-hidden">
                                  <FileText size={14} className="text-blue-500 shrink-0" />
                                  <span className="text-xs text-neutral-700 dark:text-neutral-200 truncate max-w-[200px] font-medium">
                                    여권: {passportFile.name}
                                  </span>
                                </div>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => document.getElementById("passport-upload-input")?.click()}
                                    className="text-[11px] font-bold text-blue-600 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300 transition-colors"
                                  >
                                    변경
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() => setPassportFile(null)}
                                    className="text-[11px] font-bold text-red-500 hover:text-red-600 dark:text-red-400 dark:hover:text-red-300 transition-colors"
                                  >
                                    삭제
                                  </button>
                                </div>
                              </div>
                            )}
                            
                            {alienRegistrationCardFile && (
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
                            )}
                          </div>
                        )}
                      </div>
`;
  content = content.substring(0, startIndex) + replacement + content.substring(endIndex);
  console.log("Successfully replaced the block.");
  fs.writeFileSync(file, content);
} else {
  console.log("Could not find start or end index.", startIndex, endIndex);
}
