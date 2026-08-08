const fs = require('fs');
let code = fs.readFileSync('src/components/ImmigrationTasksJobs.tsx', 'utf8');

const returnTarget = `  return (
    <div className="max-w-6xl mx-auto space-y-6">`;

const returnReplacement = `  return (
    <>
    <div className="max-w-6xl mx-auto space-y-6">`;

code = code.replace(returnTarget, returnReplacement);

const endTarget = `      </AnimatePresence>
    </div>
  );
}`;

const endReplacement = `      </AnimatePresence>
    </>
  );
}`;

code = code.replace(endTarget, endReplacement);
fs.writeFileSync('src/components/ImmigrationTasksJobs.tsx', code);
