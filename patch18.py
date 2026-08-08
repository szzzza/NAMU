import re

with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()

# Add </fieldset> right before </form>
fieldset_close_old = """                  </section>
                </form>"""
fieldset_close_new = """                  </section>
                </fieldset>
                </form>"""
code = code.replace(fieldset_close_old, fieldset_close_new)

# Replace buttons
buttons_old = """              <div className="p-6 border-t border-neutral-100 dark:border-neutral-800 flex gap-3 shrink-0 bg-neutral-50 dark:bg-neutral-900">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 px-4 py-3 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-xl hover:bg-white dark:hover:bg-neutral-800 transition-colors font-medium"
                >
                  취소
                </button>
                <button
                  form="foreign-job-seeker-form"
                  type="submit"
                  disabled={submitting}
                  className="flex-1 px-4 py-3 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors font-medium flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {submitting ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}
                  {(formData as any).id ? '수정하기' : '등록하기'}
                </button>
              </div>"""

buttons_new = """              <div className="p-6 border-t border-neutral-100 dark:border-neutral-800 flex gap-3 shrink-0 bg-neutral-50 dark:bg-neutral-900">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="flex-1 px-4 py-3 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 rounded-xl hover:bg-white dark:hover:bg-neutral-800 transition-colors font-medium"
                >
                  {isViewMode ? '닫기' : '취소'}
                </button>
                {isViewMode ? (
                  <button
                    type="button"
                    onClick={() => setIsViewMode(false)}
                    className="flex-1 px-4 py-3 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors font-medium flex items-center justify-center gap-2"
                  >
                    수정하기
                  </button>
                ) : (
                  <button
                    form="foreign-job-seeker-form"
                    type="submit"
                    disabled={submitting}
                    className="flex-1 px-4 py-3 bg-blue-600 text-white rounded-xl hover:bg-blue-700 transition-colors font-medium flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    {submitting ? <Loader2 size={18} className="animate-spin" /> : <CheckCircle2 size={18} />}
                    {(formData as any).id ? '저장하기' : '등록하기'}
                  </button>
                )}
              </div>"""
code = code.replace(buttons_old, buttons_new)

with open('src/components/ImmigrationTasksForeigners.tsx', 'w') as f:
    f.write(code)

print("Patched closing fieldset and buttons")
