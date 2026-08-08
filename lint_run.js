const { execSync } = require('child_process');
try {
  const result = execSync('npm run lint', { stdio: 'pipe' });
  console.log("SUCCESS");
} catch (error) {
  console.log("FAILED");
}
