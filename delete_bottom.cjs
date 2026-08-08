const fs = require('fs');

function removeBottomBar(file, bottomBarText) {
  let content = fs.readFileSync(file, 'utf8');
  
  // Try to find the bottom bar div
  // It looks like: <div className="pt-4 border-t border-neutral-100 ... flex gap-2 ... </div> </div> (it's the last child before modal)
  
  // Find the Future Editor Action Bar or similar in passport
  const pt4Index = content.indexOf('<div className="pt-4 border-t border-neutral-100 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-neutral-50 dark:bg-neutral-800/10 p-4 rounded-2xl">');
  
  if (pt4Index !== -1) {
    // Find matching closing div for this block.
    // It's easier to just use regex replacing from this div up to right before {/* Interactive OCR Region Editor Modal */} or the end.
    let endIndex = content.indexOf('{/* Interactive OCR Region Editor Modal */}');
    if(endIndex === -1) endIndex = content.indexOf('{isEditorOpen && (');
    
    if (endIndex !== -1) {
      // Remove everything between pt4Index and endIndex
      content = content.slice(0, pt4Index) + content.slice(endIndex);
    }
  }
  
  fs.writeFileSync(file, content, 'utf8');
}

removeBottomBar('src/components/document-ocr/PassportOcrRegionSettings.tsx');
removeBottomBar('src/components/document-ocr/ResidenceCardOcrRegionSettings.tsx');

console.log("Deleted bottom action bars");
