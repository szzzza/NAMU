const fs = require('fs');
const content = fs.readFileSync('src/components/ImmigrationTasksJobs.tsx', 'utf8');

// The original API might return full urls in jobploy without domain, or it does return with domain. 
// looking at curl output it returns full url: "https://www.jobploy.kr/ko/..."
// so it's correct.

