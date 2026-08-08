const fs = require('fs');

const file = 'src/components/document-ocr/ResidenceCardOcrRegionSettings.tsx';
let content = fs.readFileSync(file, 'utf8');

// Fix mt-12
content = content.replace(/className="space-y-6 mt-12"/g, 'className="space-y-6"');

// Replace select inputs
const oldSelects = `<div className="flex gap-4">
        <select 
          value={docType} 
          onChange={(e) => setDocType(e.target.value as ResidenceDocumentType)}
          className="p-2 border rounded bg-white dark:bg-neutral-800 border-neutral-300 dark:border-neutral-700 text-sm"
        >
          <option value="registration">외국인등록증</option>
          <option value="residence">거소신고증</option>
          <option value="permanent">영주증</option>
        </select>

        <select 
          value={side} 
          onChange={(e) => setSide(e.target.value as ResidenceDocumentSide)}
          className="p-2 border rounded bg-white dark:bg-neutral-800 border-neutral-300 dark:border-neutral-700 text-sm"
        >
          <option value="front">앞면</option>
          <option value="back">뒷면</option>
        </select>
      </div>`;

const newSelects = `<div className="flex gap-3">
        <div className="relative">
          <select 
            value={docType} 
            onChange={(e) => setDocType(e.target.value as ResidenceDocumentType)}
            className="appearance-none bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 text-sm font-semibold rounded-xl px-4 py-2.5 pr-10 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all cursor-pointer hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <option value="registration">외국인등록증</option>
            <option value="residence">거소신고증</option>
            <option value="permanent">영주증</option>
          </select>
          <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-neutral-400 dark:text-neutral-500">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
          </div>
        </div>

        <div className="relative">
          <select 
            value={side} 
            onChange={(e) => setSide(e.target.value as ResidenceDocumentSide)}
            className="appearance-none bg-neutral-50 dark:bg-neutral-800/50 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-200 text-sm font-semibold rounded-xl px-4 py-2.5 pr-10 focus:outline-hidden focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500 transition-all cursor-pointer hover:bg-neutral-100 dark:hover:bg-neutral-800"
          >
            <option value="front">앞면</option>
            <option value="back">뒷면</option>
          </select>
          <div className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none text-neutral-400 dark:text-neutral-500">
            <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="m6 9 6 6 6-6"/></svg>
          </div>
        </div>
      </div>`;

content = content.replace(oldSelects, newSelects);

fs.writeFileSync(file, content, 'utf8');
console.log('Done');
