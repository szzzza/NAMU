const fs = require('fs');
let content = fs.readFileSync('src/components/ImmigrationTasksJobs.tsx', 'utf8');

content = content.replace(
  `const [activeTab, setActiveTab] = useState<'visa' | 'e74r' | 'favorites'>('visa');`,
  `const [activeTab, setActiveTab] = useState<'all' | 'sites' | 'favorites'>('all');`
);

content = content.replace(
  `const fetchJobs = async (pageNum: number = 1, isLoadMore: boolean = false, type: 'visa' | 'e74r' | 'favorites' = activeTab) => {
    if (type === 'favorites') type = 'visa'; // backend only supports visa or e74r, favorites uses local state`,
  `const fetchJobs = async (pageNum: number = 1, isLoadMore: boolean = false, type: 'all' | 'sites' | 'favorites' = activeTab) => {
    if (type === 'favorites' || type === 'sites') type = 'all';`
);

// Update tab buttons
content = content.replace(
  /onClick=\{\(\) => setActiveTab\('visa'\)\}/g,
  `onClick={() => setActiveTab('all')}`
);
content = content.replace(
  /activeTab === 'visa'/g,
  `activeTab === 'all'`
);

content = content.replace(
  /onClick=\{\(\) => setActiveTab\('e74r'\)\}.*?E-7-4R\(인구감소채용\).*?<\/button>/s,
  `onClick={() => setActiveTab('sites')}
          className={cn(
            "px-6 py-2 text-sm font-bold rounded-lg transition-all",
            activeTab === 'sites' 
              ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm" 
              : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300"
          )}
        >
          채용사이트
        </button>`
);

content = content.replace(
  /activeTab === 'e74r'/g,
  `activeTab === 'sites'`
);

content = content.replace(
  /<div className="flex items-center gap-3">\s*<div className="p-3 bg-blue-100 dark:bg-blue-900\/30 text-blue-600 dark:text-blue-400 rounded-2xl">\s*<Briefcase size=\{24\} \/>\s*<\/div>\s*<div>\s*<h2 className="text-2xl font-bold dark:text-white flex items-center gap-3">\s*채용정보[\s\S]*?<\/div>/,
  `<div className="flex items-center gap-3">
          <div className="p-3 bg-blue-100 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400 rounded-2xl">
            <Briefcase size={24} />
          </div>
          <div>
            <h2 className="text-2xl font-bold dark:text-white flex items-center gap-3">
              채용정보
              {fetchedAt && (
                <span className="text-xs font-normal text-neutral-400 dark:text-neutral-500 mt-1">
                  {formatDate(fetchedAt)}
                </span>
              )}
            </h2>
            <p className="text-sm text-neutral-500 dark:text-neutral-400">외국인 채용공고를 확인하세요.</p>
          </div>
        </div>`
);

// We need to inject the empty screen when `activeTab === 'sites'`
// Currently the rendering of jobs is below Search Bar.
// We can find `{loading && !loadingMore && jobs.length === 0 ? (`
// and wrap it or modify it.

fs.writeFileSync('src/components/ImmigrationTasksJobs.tsx', content);
console.log('Patched basic tabs in ImmigrationTasksJobs.tsx');
