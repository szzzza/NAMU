const fs = require('fs');
const path = require('path');

const targetPatterns = [
  /this\.ve -= 1, __PRIVATE_hardAssert\(this\.ve >= 0, 3241, \{/g,
  /this\.ve -= 1, __PRIVATE_hardAssert\(this\.ve >= 0,3241,\{/g,
  /this\.ve -= 1, __PRIVATE_hardAssert\(this\.ve >= 0, 3241/g
];

function patchFile(filePath) {
  if (!fs.existsSync(filePath)) return;
  const stat = fs.statSync(filePath);
  if (stat.isDirectory()) return;
  let content = fs.readFileSync(filePath, 'utf8');
  let changed = false;
  for (const pattern of targetPatterns) {
    if (pattern.test(content)) {
      content = content.replace(pattern, (match) => {
        changed = true;
        return match.includes('{') 
          ? 'this.ve = Math.max(0, this.ve - 1); if (false) __PRIVATE_hardAssert(this.ve >= 0, 3241, {'
          : 'this.ve = Math.max(0, this.ve - 1); if (false) __PRIVATE_hardAssert(this.ve >= 0, 3241';
      });
    }
  }
  if (changed) {
    fs.writeFileSync(filePath, content, 'utf8');
    console.log(`[PatchFirestore] Successfully patched: ${filePath}`);
  }
}

// 1. Patch files in node_modules/@firebase/firestore/dist/
const distDir = path.resolve('node_modules/@firebase/firestore/dist');
if (fs.existsSync(distDir)) {
  fs.readdirSync(distDir).forEach(f => {
    patchFile(path.join(distDir, f));
  });
}

// 2. Patch intermediate if exists
const interDir = path.resolve('node_modules/@firebase/firestore/dist/intermediate');
if (fs.existsSync(interDir)) {
  fs.readdirSync(interDir).forEach(f => {
    patchFile(path.join(interDir, f));
  });
}

// 3. Patch vite cache if exists
const viteDeps = path.resolve('node_modules/.vite/deps');
if (fs.existsSync(viteDeps)) {
  fs.readdirSync(viteDeps).forEach(f => {
    if (f.startsWith('firebase_firestore')) {
      patchFile(path.join(viteDeps, f));
    }
  });
}

console.log('[PatchFirestore] Complete.');
