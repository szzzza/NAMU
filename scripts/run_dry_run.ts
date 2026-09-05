import { dryRunBackfillTaskFiles } from '../src/services/unifiedFileService';
import { auth } from '../src/firebase';
import { signInAnonymously } from 'firebase/auth';

async function run() {
  console.log('=== STARTING DRY-RUN BACKFILL TASK FILES ===');
  try {
    try {
      await signInAnonymously(auth);
      console.log('Signed in anonymously for dry run');
    } catch (authErr) {
      console.warn('Anonymous auth failed, attempting unauthenticated or custom auth:', authErr);
    }

    const res = await dryRunBackfillTaskFiles();
    console.log('DRY_RUN_RESULTS:' + JSON.stringify(res, null, 2));
  } catch (err) {
    console.error('Error running dry-run backfill:', err);
    process.exit(1);
  }
}

run().then(() => {
  console.log('=== DRY-RUN COMPLETED ===');
  process.exit(0);
});
