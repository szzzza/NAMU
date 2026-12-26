import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { getStorage } from "firebase-admin/storage";
import path from "path";
import fs from "fs";
import appletConfig from "../firebase-applet-config.json" with { type: "json" };

let adminDb: any = null;
let adminStorage: any = null;
let adminAuth: any = null;

function getLoadedConfig() {
  const configPath = path.join(process.cwd(), "firebase-applet-config.json");
  if (fs.existsSync(configPath)) {
    try {
      return JSON.parse(fs.readFileSync(configPath, "utf8"));
    } catch {
      return appletConfig;
    }
  }
  return appletConfig;
}

function parseServiceAccountJson(raw: string): any {
  let text = raw.trim();
  if (!text.startsWith("{") && text.length > 50) {
    try {
      const decoded = Buffer.from(text, "base64").toString("utf8");
      if (decoded.trim().startsWith("{")) {
        text = decoded.trim();
      }
    } catch {
      // Fall through to JSON.parse
    }
  }
  const sa = JSON.parse(text);
  if (sa?.private_key && typeof sa.private_key === "string") {
    sa.private_key = sa.private_key.replace(/\\n/g, "\n");
  }
  return sa;
}

export function getAdminApp() {
  if (!getApps().length) {
    try {
      const config = getLoadedConfig();
      const saKeyEnv = process.env.FIREBASE_SERVICE_ACCOUNT_KEY || process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
      const saPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
      const localSaPath = path.join(process.cwd(), "service-account.json");
      const backendProjectId = process.env.FIREBASE_PROJECT_ID || config?.projectId;

      if (saKeyEnv) {
        console.log("[Firebase Admin] Initializing with Service Account JSON from Environment Variable.");
        const serviceAccount = parseServiceAccountJson(saKeyEnv);
        return initializeApp({
          credential: cert(serviceAccount),
          projectId: backendProjectId || serviceAccount.project_id
        });
      } else if (saPath && fs.existsSync(saPath)) {
        console.log(`[Firebase Admin] Initializing with Service Account file from path: ${saPath}`);
        const serviceAccount = parseServiceAccountJson(fs.readFileSync(saPath, "utf8"));
        return initializeApp({
          credential: cert(serviceAccount),
          projectId: backendProjectId || serviceAccount.project_id
        });
      } else if (fs.existsSync(localSaPath)) {
        console.log("[Firebase Admin] Initializing with local service-account.json file.");
        const serviceAccount = parseServiceAccountJson(fs.readFileSync(localSaPath, "utf8"));
        return initializeApp({
          credential: cert(serviceAccount),
          projectId: backendProjectId || serviceAccount.project_id
        });
      } else if (backendProjectId) {
        console.log(`[Firebase Admin] Initializing with Project ID: ${backendProjectId}`);
        return initializeApp({
          projectId: backendProjectId,
          storageBucket: config?.storageBucket
        });
      } else {
        console.log("[Firebase Admin] Initializing with default Application Default Credentials (ADC).");
        return initializeApp();
      }
    } catch (initErr) {
      console.warn("[Firebase Admin] Error during initializeApp:", initErr);
      return null;
    }
  }
  return getApps()[0] || null;
}

export function getAdminDb() {
  if (!adminDb) {
    try {
      const app = getAdminApp();
      if (!app) return null;
      const config = getLoadedConfig();
      const backendDbId = process.env.FIREBASE_DATABASE_ID || config?.firestoreDatabaseId;
      if (backendDbId) {
        console.log(`[Firebase Admin] Initializing Firestore with Database ID: ${backendDbId}`);
        adminDb = getFirestore(app, backendDbId);
      } else {
        adminDb = getFirestore(app);
      }
      console.log("[Firebase Admin] Admin Firestore initialized successfully.");
    } catch (e) {
      console.warn("[Firebase Admin] Failed to initialize firebase-admin SDK:", e);
      adminDb = null;
    }
  }
  return adminDb;
}

export function getAdminStorage() {
  if (!adminStorage) {
    try {
      const app = getAdminApp();
      if (!app) return null;
      const config = getLoadedConfig();
      const bucketName = process.env.FIREBASE_STORAGE_BUCKET || config?.storageBucket;
      adminStorage = bucketName ? getStorage(app).bucket(bucketName) : getStorage(app).bucket();
      console.log("[Firebase Admin] Admin Storage bucket initialized successfully.");
    } catch (e) {
      console.warn("[Firebase Admin] Failed to initialize firebase-admin storage:", e);
      adminStorage = null;
    }
  }
  return adminStorage;
}

export function getAdminAuth() {
  if (!adminAuth) {
    try {
      const app = getAdminApp();
      if (!app) return null;
      adminAuth = getAuth(app);
      console.log("[Firebase Admin] Admin Auth initialized successfully.");
    } catch (e) {
      console.warn("[Firebase Admin] Failed to initialize firebase-admin auth:", e);
      adminAuth = null;
    }
  }
  return adminAuth;
}

export { getAuth };
