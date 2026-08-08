with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()

# Replace all indigo to blue globally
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
code = code.replace('indigo-950', 'blue-950')

with open('src/components/ImmigrationTasksForeigners.tsx', 'w') as f:
    f.write(code)

print("Patched indigo to blue globally")
