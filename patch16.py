import re

with open('src/components/ImmigrationTasksForeigners.tsx', 'r') as f:
    code = f.read()

handle_submit_old = """    try {
      await addDoc(collection(db, 'foreign_job_seekers'), {
        ...formData,
        createdAt: serverTimestamp()
      });"""

handle_submit_new = """    try {
      const dataToSave = { ...formData };
      const seekerId = (dataToSave as any).id;
      delete (dataToSave as any).id;
      
      if (seekerId) {
        const docRef = doc(db, 'foreign_job_seekers', seekerId);
        await updateDoc(docRef, {
          ...dataToSave,
          updatedAt: serverTimestamp()
        });
      } else {
        await addDoc(collection(db, 'foreign_job_seekers'), {
          ...dataToSave,
          createdAt: serverTimestamp()
        });
      }"""

if handle_submit_old in code:
    code = code.replace(handle_submit_old, handle_submit_new)
    print("Patched handleSubmit")
else:
    print("Could not find handleSubmit")

card_start_old = """          {filteredSeekers.map((seeker, idx) => (
            <motion.div
              key={seeker.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: (idx % 15) * 0.05 }}
              className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 hover:shadow-md transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-4"
            >"""

card_start_new = """          {filteredSeekers.map((seeker, idx) => (
            <motion.div
              key={seeker.id}
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: (idx % 15) * 0.05 }}
              onClick={() => {
                setFormData({ ...initialFormState, ...seeker } as any);
                setIsModalOpen(true);
              }}
              className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-4 hover:shadow-md transition-all flex flex-col md:flex-row items-start md:items-center justify-between gap-4 cursor-pointer"
            >"""

if card_start_old in code:
    code = code.replace(card_start_old, card_start_new)
    print("Patched card click")
else:
    print("Could not find card start")

with open('src/components/ImmigrationTasksForeigners.tsx', 'w') as f:
    f.write(code)

