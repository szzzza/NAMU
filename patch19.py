import re

with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()

# Add <fieldset> right after <form ...>
form_open_old = '<form id="foreign-job-seeker-form" onSubmit={handleSubmit} className="space-y-8">'
form_open_new = '<form id="foreign-job-seeker-form" onSubmit={handleSubmit} className="space-y-8">\n                  <fieldset disabled={isViewMode} className={cn("space-y-8", isViewMode && "opacity-90")}>'
code = code.replace(form_open_old, form_open_new)

with open('src/components/ImmigrationTasksForeigners.tsx', 'w') as f:
    f.write(code)

print("Added fieldset opening")
