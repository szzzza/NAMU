import re

with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()

# Add ChevronDown to imports
code = code.replace("GraduationCap, Building2 } from 'lucide-react';", "GraduationCap, Building2, ChevronDown } from 'lucide-react';")

# Add ChevronDown icon for TOPIK
topik_old = """<span className="absolute right-8 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px] pointer-events-none">급</span>"""
topik_new = """<span className="absolute right-8 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px] pointer-events-none">급</span>
                          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" size={16} />"""
code = code.replace(topik_old, topik_new)

# Add ChevronDown icon for KIIP
kiip_old = """<span className="absolute right-8 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px] pointer-events-none">단계</span>"""
kiip_new = """<span className="absolute right-8 top-1/2 -translate-y-1/2 text-neutral-500 font-medium text-[13px] pointer-events-none">단계</span>
                          <ChevronDown className="absolute right-3 top-1/2 -translate-y-1/2 text-neutral-400 pointer-events-none" size={16} />"""
code = code.replace(kiip_old, kiip_new)

with open('src/components/ImmigrationTasksForeigners.tsx', 'w') as f:
    f.write(code)

print("Patched chevrons")
