import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import path from "path";
import fs from "fs";

let adminDb: any = null;

export function getAdminDb() {
  if (!adminDb) {
    try {
      const configPath = path.join(process.cwd(), "firebase-applet-config.json");
      let app;
      
      // Look for Service Account Credentials in the environment or files
      const saKeyEnv = process.env.FIREBASE_SERVICE_ACCOUNT_KEY || process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
      const saPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
      const localSaPath = path.join(process.cwd(), "service-account.json");
      
      const backendProjectId = process.env.FIREBASE_PROJECT_ID;
      
      if (!getApps().length) {
        if (saKeyEnv) {
          console.log("[Firebase Admin] Initializing with Service Account JSON from Environment Variable.");
          const serviceAccount = JSON.parse(saKeyEnv.trim());
          app = initializeApp({
            credential: cert(serviceAccount),
            projectId: backendProjectId || serviceAccount.project_id
          });
        } else if (saPath && fs.existsSync(saPath)) {
          console.log(`[Firebase Admin] Initializing with Service Account file from path: ${saPath}`);
          const serviceAccount = JSON.parse(fs.readFileSync(saPath, "utf8"));
          app = initializeApp({
            credential: cert(serviceAccount),
            projectId: backendProjectId || serviceAccount.project_id
          });
        } else if (fs.existsSync(localSaPath)) {
          console.log("[Firebase Admin] Initializing with local service-account.json file.");
          const serviceAccount = JSON.parse(fs.readFileSync(localSaPath, "utf8"));
          app = initializeApp({
            credential: cert(serviceAccount),
            projectId: backendProjectId || serviceAccount.project_id
          });
        } else if (backendProjectId) {
          console.log(`[Firebase Admin] Initializing with Environment Project ID: ${backendProjectId}`);
          app = initializeApp({
            projectId: backendProjectId,
          });
        } else if (fs.existsSync(configPath)) {
          const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
          console.log(`[Firebase Admin] Initializing with Application Default Credentials (ADC) for project: ${config.projectId}`);
          app = initializeApp({
            projectId: config.projectId,
          });
        } else {
          console.log("[Firebase Admin] Initializing with default Application Default Credentials (ADC).");
          app = initializeApp();
        }
      } else {
        app = getApps()[0];
      }
      
      // Initialize Firestore Database
      const backendDbId = process.env.FIREBASE_DATABASE_ID;
      if (backendDbId) {
        console.log(`[Firebase Admin] Initializing Firestore with custom Database ID: ${backendDbId}`);
        adminDb = getFirestore(app, backendDbId);
      } else if (fs.existsSync(configPath)) {
        const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
        adminDb = getFirestore(app, config.firestoreDatabaseId || "(default)");
      } else {
        adminDb = getFirestore(app);
      }
      console.log("[Firebase Admin] Admin Firestore initialized successfully.");
    } catch (e) {
      console.error("[Firebase Admin] Failed to initialize firebase-admin SDK:", e);
    }
  }
  return adminDb;
}

export { getAuth };
