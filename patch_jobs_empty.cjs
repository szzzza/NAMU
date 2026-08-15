const fs = require('fs');
let content = fs.readFileSync('src/components/ImmigrationTasksJobs.tsx', 'utf8');

const targetStr = `{loading && !loadingMore && jobs.length === 0 ? (`;
const replaceStr = `
      {activeTab === 'sites' ? (
        <div className="flex flex-col items-center justify-center py-32 text-neutral-500 bg-white dark:bg-neutral-900 rounded-2xl border border-neutral-100 dark:border-neutral-800">
          <Briefcase size={48} className="mb-4 text-neutral-300 dark:text-neutral-700" />
          <p className="text-lg font-medium dark:text-neutral-300">고용24 채용정보를 준비하고 있습니다.</p>
        </div>
      ) : loading && !loadingMore && jobs.length === 0 ? (`;

content = content.replace(targetStr, replaceStr);

// Now I also need to remove the "Filter Row" entirely if activeTab === 'sites'?
// Well, the prompt says "채용사이트 탭에는 임시로 “고용24 채용정보를 준비하고 있습니다.”라는 빈 화면만 표시해줘."
// So if activeTab === 'sites', we can hide the filter row too.

const filterRowStart = `{/* Filter Row */}`;
const newFilterRowStart = `{activeTab !== 'sites' && (
        <>
        {/* Filter Row */}`;

content = content.replace(filterRowStart, newFilterRowStart);

const filterRowEnd = `</form>
      </div>`;
const newFilterRowEnd = `</form>
      </div>
      </>
      )}`;

content = content.replace(filterRowEnd, newFilterRowEnd);

fs.writeFileSync('src/components/ImmigrationTasksJobs.tsx', content);
console.log('Patched empty screen for sites tab');
