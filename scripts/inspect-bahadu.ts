import { getAdminDb } from '../server/firebaseAdmin.ts';

async function main() {
  const db = getAdminDb();
  const taskDoc = await db.collection('tasks').doc('GA84apRZBr0QOOqEuESR').get();
  console.log('Task GA84apRZBr0QOOqEuESR:');
  console.log(JSON.stringify(taskDoc.data(), null, 2));

  const seekerDoc = await db.collection('foreign_job_seekers').doc('qBp3MO1f1hIT4PUyJwVY').get();
  console.log('Seeker qBp3MO1f1hIT4PUyJwVY:');
  console.log(JSON.stringify(seekerDoc.data(), null, 2));
}

main().catch(console.error);
