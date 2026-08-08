import { getAdminDb } from "./server/firebaseAdmin.ts";
import fs from "fs";
import path from "path";

async function run() {
  try {
    const db = getAdminDb();
    const snapshot = await db.collection("document_templates").get();
    console.log(`Total templates: ${snapshot.size}`);
    snapshot.forEach((doc) => {
      const data = doc.data();
      const name = data.name || "";
      const fileName = data.fileName || "";
      const templateKey = data.templateKey || "undefined";
      
      const matchKeywords = ["대행", "위임장", "통합", "거주", "warrant", "agency", "mandate", "residence", "application"];
      const isMatch = matchKeywords.some(kw => 
        name.toLowerCase().includes(kw) || 
        fileName.toLowerCase().includes(kw) || 
        templateKey.toLowerCase().includes(kw)
      );
      
      if (isMatch) {
        console.log(`ID: ${doc.id}`);
        console.log(`  name: "${name}"`);
        console.log(`  templateKey: "${templateKey}"`);
        console.log(`  fileName: "${fileName}"`);
        if (data.files) {
          console.log(`  files:`);
          data.files.forEach((f: any) => {
            console.log(`    - name: "${f.fileName}", category: "${f.fileCategory}", id: "${f.driveFileId}"`);
          });
        } else {
          console.log(`  files: none`);
        }
        console.log("-----------------------------------------");
      }
    });
  } catch (err) {
    console.error("Error dumping templates:", err);
  }
}

run();
