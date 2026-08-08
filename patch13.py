import re

with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()

kiip_old = """<option value="">선택</option>
                            <option value="0">0</option>
                            <option value="1">1</option>"""

kiip_new = """<option value="">선택</option>
                            <option value="1">1</option>"""
code = code.replace(kiip_old, kiip_new)

with open('src/components/ImmigrationTasksForeigners.tsx', 'w') as f:
    f.write(code)

print("Patched KIIP options")
