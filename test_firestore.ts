import { getFirestore } from 'firebase-admin/firestore';
import admin from 'firebase-admin';
import * as fs from 'fs';
const config = JSON.parse(fs.readFileSync('firebase-applet-config.json', 'utf8'));
admin.initializeApp({ projectId: config.projectId });
const db = getFirestore(config.firestoreDatabaseId || "(default)");
async function run() {
  const snapshot = await db.collection("jobs").where("site", "==", "work24").limit(1).get();
  snapshot.forEach(doc => console.log(doc.id, doc.data().wantedAuthNo));
}
run();
