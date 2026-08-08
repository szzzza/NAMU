import re
with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()
code = code.replace("GraduationCap, Building2 } from 'lucide-react';", "GraduationCap, Building2, ChevronDown } from 'lucide-react';")
with open('src/components/ImmigrationTasksForeigners.tsx', 'w') as f:
    f.write(code)
print("Import added")
