import re

with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()

# Make other inputs look like the new ones (px-3 py-2.5 text-sm rounded-lg)
code = re.sub(r'className="w-full px-4 py-2\.5 border border-neutral-200 dark:border-neutral-700 rounded-xl', r'className="w-full px-3 py-2.5 border border-neutral-200 dark:border-neutral-700 rounded-lg text-sm', code)
code = re.sub(r'rounded-xl focus:ring-2', r'rounded-lg focus:ring-2', code)
code = re.sub(r'text-sm font-medium text-neutral-700', r'text-[13px] font-medium text-neutral-700', code)
code = re.sub(r'mb-1"', r'mb-1.5"', code)

with open('src/components/ImmigrationTasksForeigners.tsx', 'w') as f:
    f.write(code)
    
print("Patched inputs successfully")
