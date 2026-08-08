const fs = require('fs');

const tabsReplacement = `      <div className="flex items-center space-x-1 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-xl mb-4 max-w-max">
        <button
          onClick={() => setActiveTab('visa')}
          className={cn(
            "px-6 py-2 text-sm font-bold rounded-lg transition-all",
            activeTab === 'visa' 
              ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm" 
              : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300"
          )}
        >
          전체 채용
        </button>
        <div className="w-px h-4 bg-neutral-300 dark:bg-neutral-600 mx-1"></div>
        <button
          onClick={() => setActiveTab('e74r')}
          className={cn(
            "px-6 py-2 text-sm font-bold rounded-lg transition-all",
            activeTab === 'e74r' 
              ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-sm" 
              : "text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300"
          )}
        >
          인구감소 채용
        </button>
        <div className="w-px h-4 bg-neutral-300 dark:bg-neutral-600 mx-1"></div>
        <button
          onClick={() => setActiveTab('favorites')}
          className={cn(
            "px-4 py-2 text-sm font-bold rounded-lg transition-all flex items-center justify-center gap-1.5",
            activeTab === 'favorites' 
              ? "bg-white dark:bg-neutral-900 text-pink-500 shadow-sm" 
              : "text-neutral-500 hover:text-pink-500 dark:text-neutral-400 dark:hover:text-pink-400"
          )}
        >
          찜 목록 <Heart size={16} className={activeTab === 'favorites' ? "fill-pink-500" : ""} />
        </button>
      </div>`;

const filterReplacement = `      {/* Filter Row */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-3 flex flex-col gap-3 relative z-20 filter-dropdown-container">
        
        <div className="flex flex-wrap items-center gap-2">
          {/* Sort Dropdown */}
          <div className="relative">
            <button 
              onClick={() => setOpenDropdown(openDropdown === 'sort' ? null : 'sort')}
              className="flex items-center gap-2 px-4 py-2.5 bg-neutral-50 dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-100 dark:hover:bg-neutral-700 transition-colors text-sm min-w-[120px] justify-between"
            >
              <span className="text-neutral-500 dark:text-neutral-400">정렬</span>
              <span className="font-bold text-neutral-900 dark:text-white">
                {sortBy === 'recent' ? '등록일순' : '마감일순'}
              </span>
              <ChevronDown size={14} className="text-neutral-400" />
            </button>
            <AnimatePresence>
              {openDropdown === 'sort' && (
                <motion.div 
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 5 }}
                  transition={{ duration: 0.15 }}
                  className="absolute top-full left-0 mt-2 w-48 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg overflow-hidden flex flex-col z-50"
                >
                  <div className="w-full p-1">
                    <button
                      onClick={() => { setSortBy('recent'); setOpenDropdown(null); }}
                      className={cn(
                        "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors",
                        sortBy === 'recent' ? "text-blue-600 font-bold bg-blue-50 dark:bg-blue-900/20" : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                      )}
                    >
                      등록일순
                      {sortBy === 'recent' && <Check size={16} />}
                    </button>
                    <button
                      onClick={() => { setSortBy('deadline'); setOpenDropdown(null); }}
                      className={cn(
                        "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors",
                        sortBy === 'deadline' ? "text-blue-600 font-bold bg-blue-50 dark:bg-blue-900/20" : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                      )}
                    >
                      마감일순
                      {sortBy === 'deadline' && <Check size={16} />}
                    </button>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Site Dropdown */}
          <div className="relative">
            <button 
              onClick={() => setOpenDropdown(openDropdown === 'site' ? null : 'site')}
              className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors text-sm min-w-[130px] justify-between"
            >
              <span className="text-neutral-500 dark:text-neutral-400">채용사이트</span>
              <span className="font-bold text-neutral-900 dark:text-white truncate max-w-[80px]">
                {getDropdownLabel(selectedSites)}
              </span>
              <ChevronDown size={14} className="text-neutral-400" />
            </button>
            <AnimatePresence>
              {openDropdown === 'site' && (
                <motion.div 
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 5 }}
                  transition={{ duration: 0.15 }}
                  className="absolute top-full left-0 mt-2 w-56 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg overflow-hidden flex flex-col z-50"
                >
                  <div className="w-full max-h-64 overflow-y-auto p-1">
                    {SITES.map(site => {
                      const isSelected = site === "전체" 
                        ? selectedSites.length === 0 
                        : selectedSites.includes(site);
                      
                      return (
                        <button
                          key={site}
                          onClick={() => toggleSite(site)}
                          className={cn(
                            "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors",
                            isSelected
                              ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/20"
                              : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                          )}
                        >
                          {site}
                          {isSelected && <Check size={16} />}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Job Category Dropdown */}
          <div className="relative">
            <button 
              onClick={() => setOpenDropdown(openDropdown === 'job' ? null : 'job')}
              className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors text-sm min-w-[120px] justify-between"
            >
              <span className="text-neutral-500 dark:text-neutral-400">직무</span>
              <span className="font-bold text-neutral-900 dark:text-white truncate max-w-[80px]">
                {getDropdownLabel(selectedJobCategories)}
              </span>
              <ChevronDown size={14} className="text-neutral-400" />
            </button>
            <AnimatePresence>
              {openDropdown === 'job' && (
                <motion.div 
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 5 }}
                  transition={{ duration: 0.15 }}
                  className="absolute top-full left-0 mt-2 w-64 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg overflow-hidden flex flex-col z-50"
                >
                  <div className="w-full max-h-64 overflow-y-auto p-1">
                    {JOB_CATEGORIES.map(category => {
                      const isSelected = category === "전체" 
                        ? selectedJobCategories.length === 0 
                        : selectedJobCategories.includes(category);
                      
                      return (
                        <button
                          key={category}
                          onClick={() => toggleCategory(category)}
                          className={cn(
                            "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors",
                            isSelected
                              ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/20"
                              : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                          )}
                        >
                          {category}
                          {isSelected && <Check size={16} />}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          {/* Location Dropdown */}
          <div className="relative">
            <button 
              onClick={() => setOpenDropdown(openDropdown === 'location' ? null : 'location')}
              className="flex items-center gap-2 px-4 py-2.5 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg hover:bg-neutral-50 dark:hover:bg-neutral-800 transition-colors text-sm min-w-[120px] justify-between"
            >
              <span className="text-neutral-500 dark:text-neutral-400">근무지</span>
              <span className="font-bold text-neutral-900 dark:text-white truncate max-w-[60px]">
                {getDropdownLabel(selectedLocations)}
              </span>
              <ChevronDown size={14} className="text-neutral-400" />
            </button>
            <AnimatePresence>
              {openDropdown === 'location' && (
                <motion.div 
                  initial={{ opacity: 0, y: 5 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: 5 }}
                  transition={{ duration: 0.15 }}
                  className="absolute top-full left-0 mt-2 w-64 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-xl shadow-lg overflow-hidden flex flex-col z-50"
                >
                  <div className="w-full max-h-64 overflow-y-auto p-1">
                    {LOCATIONS.map(location => {
                      const isSelected = location === "전체" 
                        ? selectedLocations.length === 0 
                        : selectedLocations.includes(location);
                      
                      return (
                        <button
                          key={location}
                          onClick={() => toggleLocation(location)}
                          className={cn(
                            "w-full flex items-center justify-between px-4 py-2.5 text-sm rounded-lg transition-colors",
                            isSelected
                              ? "text-blue-600 dark:text-blue-400 font-bold bg-blue-50 dark:bg-blue-900/20"
                              : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-50 dark:hover:bg-neutral-800"
                          )}
                        >
                          {location}
                          {isSelected && <Check size={16} />}
                        </button>
                      );
                    })}
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </div>

        {/* Selected Badges Row */}
        {(selectedSites.length > 0 || selectedJobCategories.length > 0 || selectedLocations.length > 0) && (
          <div className="flex flex-wrap gap-2 pb-1">
            {selectedSites.map(site => (
              <span key={"site-" + site} className="inline-flex items-center gap-1 px-3 py-1 bg-indigo-50 dark:bg-indigo-900/30 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 rounded-full text-xs font-medium">
                {site}
                <button onClick={() => removeFilter('site', site)} className="hover:text-indigo-900 dark:hover:text-indigo-100 p-0.5 rounded-full hover:bg-indigo-200 dark:hover:bg-indigo-800 transition-colors"><X size={12} /></button>
              </span>
            ))}
            {selectedJobCategories.map(cat => (
              <span key={"cat-" + cat} className="inline-flex items-center gap-1 px-3 py-1 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 rounded-full text-xs font-medium">
                {cat}
                <button onClick={() => removeFilter('category', cat)} className="hover:text-blue-900 dark:hover:text-blue-100 p-0.5 rounded-full hover:bg-blue-200 dark:hover:bg-blue-800 transition-colors"><X size={12} /></button>
              </span>
            ))}
            {selectedLocations.map(loc => (
              <span key={"loc-" + loc} className="inline-flex items-center gap-1 px-3 py-1 bg-emerald-50 dark:bg-emerald-900/30 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 rounded-full text-xs font-medium">
                {loc}
                <button onClick={() => removeFilter('location', loc)} className="hover:text-emerald-900 dark:hover:text-emerald-100 p-0.5 rounded-full hover:bg-emerald-200 dark:hover:bg-emerald-800 transition-colors"><X size={12} /></button>
              </span>
            ))}
            <button 
              onClick={() => { setSelectedSites([]); setSelectedJobCategories([]); setSelectedLocations([]); }}
              className="text-xs text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-300 px-2 underline underline-offset-2"
            >
              초기화
            </button>
          </div>
        )}

        {/* Search Bar */}
        <form onSubmit={handleSearchSubmit} className="relative w-full">
          <div className="absolute inset-y-0 left-0 pl-3 flex items-center pointer-events-none">
            <Search size={16} className="text-neutral-400" />
          </div>
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="검색어를 입력해주세요"
            className="w-full pl-9 pr-10 py-2.5 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500/50 dark:text-white transition-all text-sm"
          />
          {searchQuery && (
            <button 
              type="button"
              onClick={() => setSearchQuery("")}
              className="absolute inset-y-0 right-0 pr-3 flex items-center"
            >
              <div className="bg-neutral-200 dark:bg-neutral-700 rounded-full p-0.5 hover:bg-neutral-300 dark:hover:bg-neutral-600 transition-colors">
                <X size={12} className="text-neutral-500 dark:text-neutral-300" />
              </div>
            </button>
          )}
        </form>
      </div>`;

let code = fs.readFileSync('src/components/ImmigrationTasksJobs.tsx', 'utf8');

const oldTabsBlock = fs.readFileSync('tabs_block.txt', 'utf8').trim();
const oldFilterBlock = fs.readFileSync('filter_block.txt', 'utf8').trim();

if (!code.includes(oldTabsBlock)) {
  console.log("Could not find tabs block");
} else {
  code = code.replace(oldTabsBlock, tabsReplacement.trim());
}

if (!code.includes(oldFilterBlock)) {
  console.log("Could not find filter block");
} else {
  code = code.replace(oldFilterBlock, filterReplacement.trim());
}

fs.writeFileSync('src/components/ImmigrationTasksJobs.tsx', code);
