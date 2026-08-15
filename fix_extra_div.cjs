const fs = require('fs');
let content = fs.readFileSync('src/components/ImmigrationTasksJobs.tsx', 'utf8');

// There's a double </div></div> around line 403-404. Let's match it and remove one.
// We'll replace the block with the correct one.
const badBlock = `            <p className="text-sm text-neutral-500 dark:text-neutral-400">외국인 채용공고를 확인하세요.</p>
          </div>
        </div>
        </div>`;
const goodBlock = `            <p className="text-sm text-neutral-500 dark:text-neutral-400">외국인 채용공고를 확인하세요.</p>
          </div>
        </div>`;

content = content.replace(badBlock, goodBlock);
fs.writeFileSync('src/components/ImmigrationTasksJobs.tsx', content);
console.log('Fixed extra div');
