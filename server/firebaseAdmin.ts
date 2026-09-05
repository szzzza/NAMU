import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getStorage } from "firebase-admin/storage";
import path from "path";
import fs from "fs";

let adminDb: any = null;
let adminStorage: any = null;
let adminAuth: any = null;

export function getAdminApp() {
  if (!getApps().length) {
    const configPath = path.join(process.cwd(), "firebase-applet-config.json");
    const saKeyEnv = process.env.FIREBASE_SERVICE_ACCOUNT_KEY || process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
    const saPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
    const localSaPath = path.join(process.cwd(), "service-account.json");
    const backendProjectId = process.env.FIREBASE_PROJECT_ID;

    if (saKeyEnv) {
      console.log("[Firebase Admin] Initializing with Service Account JSON from Environment Variable.");
      const serviceAccount = JSON.parse(saKeyEnv.trim());
      return initializeApp({
        credential: cert(serviceAccount),
        projectId: backendProjectId || serviceAccount.project_id
      });
    } else if (saPath && fs.existsSync(saPath)) {
      console.log(`[Firebase Admin] Initializing with Service Account file from path: ${saPath}`);
      const serviceAccount = JSON.parse(fs.readFileSync(saPath, "utf8"));
      return initializeApp({
        credential: cert(serviceAccount),
        projectId: backendProjectId || serviceAccount.project_id
      });
    } else if (fs.existsSync(localSaPath)) {
      console.log("[Firebase Admin] Initializing with local service-account.json file.");
      const serviceAccount = JSON.parse(fs.readFileSync(localSaPath, "utf8"));
      return initializeApp({
        credential: cert(serviceAccount),
        projectId: backendProjectId || serviceAccount.project_id
      });
    } else if (backendProjectId) {
      console.log(`[Firebase Admin] Initializing with Environment Project ID: ${backendProjectId}`);
      return initializeApp({
        projectId: backendProjectId,
      });
    } else if (fs.existsSync(configPath)) {
      const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
      console.log(`[Firebase Admin] Initializing with Application Default Credentials (ADC) for project: ${config.projectId}`);
      return initializeApp({
        projectId: config.projectId,
        storageBucket: config.storageBucket
      });
    } else {
      console.log("[Firebase Admin] Initializing with default Application Default Credentials (ADC).");
      return initializeApp();
    }
  }
  return getApps()[0];
}

export function getAdminDb() {
  if (!adminDb) {
    try {
      const app = getAdminApp();
      const configPath = path.join(process.cwd(), "firebase-applet-config.json");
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

export function getAdminStorage() {
  if (!adminStorage) {
    try {
      const app = getAdminApp();
      const configPath = path.join(process.cwd(), "firebase-applet-config.json");
      let bucketName = process.env.FIREBASE_STORAGE_BUCKET;
      if (!bucketName && fs.existsSync(configPath)) {
        const config = JSON.parse(fs.readFileSync(configPath, "utf8"));
        bucketName = config.storageBucket;
      }
      adminStorage = bucketName ? getStorage(app).bucket(bucketName) : getStorage(app).bucket();
      console.log("[Firebase Admin] Admin Storage bucket initialized successfully.");
    } catch (e) {
      console.error("[Firebase Admin] Failed to initialize firebase-admin storage:", e);
    }
  }
  return adminStorage;
}

export function getAdminAuth() {
  if (!adminAuth) {
    try {
      const app = getAdminApp();
      adminAuth = getAuth(app);
      console.log("[Firebase Admin] Admin Auth initialized successfully.");
    } catch (e) {
      console.error("[Firebase Admin] Failed to initialize firebase-admin auth:", e);
    }
  }
  return adminAuth || getAuth(getAdminApp());
}

export { getAuth };
