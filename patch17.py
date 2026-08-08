import re

with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()

# Add isViewMode state
state_old = "  const [isPostcodeOpen, setIsPostcodeOpen] = useState(false);"
state_new = "  const [isPostcodeOpen, setIsPostcodeOpen] = useState(false);\n  const [isViewMode, setIsViewMode] = useState(false);"
code = code.replace(state_old, state_new)

# Card click -> setIsViewMode(true)
card_click_old = """              onClick={() => {
                setFormData({ ...initialFormState, ...seeker } as any);
                setIsModalOpen(true);
              }}"""
card_click_new = """              onClick={() => {
                setFormData({ ...initialFormState, ...seeker } as any);
                setIsViewMode(true);
                setIsModalOpen(true);
              }}"""
code = code.replace(card_click_old, card_click_new)

# Add button -> setIsViewMode(false)
add_click_old = """        <button
          onClick={() => {
             setFormData(initialFormState);
             setIsModalOpen(true);
          }}"""
add_click_new = """        <button
          onClick={() => {
             setFormData(initialFormState);
             setIsViewMode(false);
             setIsModalOpen(true);
          }}"""
code = code.replace(add_click_old, add_click_new)

# SearchableSelect in customer field
ss_old1 = """                    <SearchableSelect
                      options={[{value: '', label: '직접 입력하기'}, ...customers.map(c => ({"""
ss_new1 = """                    <SearchableSelect
                      disabled={isViewMode}
                      options={[{value: '', label: '직접 입력하기'}, ...customers.map(c => ({"""
code = code.replace(ss_old1, ss_new1)

# Form fieldset wrapper
form_open_old = """              <form id="foreign-job-seeker-form" onSubmit={handleSubmit} className="space-y-8">"""
form_open_new = """              <form id="foreign-job-seeker-form" onSubmit={handleSubmit} className="space-y-8">
                <fieldset disabled={isViewMode} className={cn("space-y-8", isViewMode && "opacity-90")}>"""
code = code.replace(form_open_old, form_open_new)

# Form fieldset close
form_close_old = """                  {/* 희망근무조건 */}"""
form_close_new = """                  {/* 희망근무조건 */}"""
# We just need to close the fieldset before the button section. Let's find the closing form tag.
# Oh, the button section is inside the form? Wait!
# The original code has buttons inside the form or outside? Let's check.
