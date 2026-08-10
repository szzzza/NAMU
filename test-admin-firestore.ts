import { getAdminDb } from "./server/firebaseAdmin.ts";
async function test() {
  const db = getAdminDb();
  if(!db) { console.log("No db"); return; }
  try {
    const res = await db.collection("jobs").limit(1).get();
    console.log("Success! size:", res.size);
  } catch(e) {
    console.error("Admin DB Error:", e);
  }
}
test();
