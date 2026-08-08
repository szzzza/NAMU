import re

with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()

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

with open('src/components/ImmigrationTasksForeigners.tsx', 'w') as f:
    f.write(code)

print("Added setIsViewMode")
