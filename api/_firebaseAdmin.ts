import path from "path";
import fs from "fs";

let cachedAdminApp: any = null;
let cachedAdminDb: any = null;
let cachedAdminAuth: any = null;

/**
 * Returns whether the code is currently running inside Google Cloud / AI Studio container
 * where Application Default Credentials (ADC) metadata server is available.
 */
function isGcpMetadataEnvironment(): boolean {
  return !!(
    process.env.K_SERVICE ||
    process.env.FUNCTION_TARGET ||
    process.env.GAE_SERVICE ||
    process.env.CLOUD_RUN_JOB ||
    process.env.GOOGLE_CLOUD_PROJECT
  );
}

/**
 * Returns whether the code is running on Vercel or in external production without GCP metadata.
 */
function isVercelOrExternalProduction(): boolean {
  if (process.env.VERCEL === "1" || process.env.VERCEL_ENV || process.env.NOW_REGION) {
    return true;
  }
  if (process.env.NODE_ENV === "production" && !isGcpMetadataEnvironment()) {
    return true;
  }
  return false;
}

/**
 * Parses Service Account JSON string safely, handling unescaped/escaped newlines in private_key.
 */
function parseServiceAccount(raw: string): any {
  let text = raw.trim();
  // Handle base64 encoded JSON
  if (!text.startsWith("{") && text.length > 50) {
    try {
      const decoded = Buffer.from(text, "base64").toString("utf8");
      if (decoded.trim().startsWith("{")) {
        text = decoded.trim();
      }
    } catch {}
  }
  const sa = JSON.parse(text);
  if (sa.private_key && typeof sa.private_key === "string") {
    sa.private_key = sa.private_key.replace(/\\n/g, "\n");
  }
  return sa;
}

/**
 * Initializes and returns the Firebase Admin App instance.
 * Strict credential priority:
 * 1. FIREBASE_SERVICE_ACCOUNT_KEY / GOOGLE_APPLICATION_CREDENTIALS_JSON env vars
 * 2. GOOGLE_APPLICATION_CREDENTIALS file path
 * 3. Local service-account.json file
 * 4. In Vercel / External Production: BLOCKS ADC fallback and throws explicit Error.
 * 5. In Google Cloud / AI Studio dev container: Falls back to ADC.
 */
export async function getAdminApp(): Promise<any> {
  if (cachedAdminApp) return cachedAdminApp;

  const adminApp = await import("firebase-admin/app");

  if (adminApp.getApps().length > 0) {
    cachedAdminApp = adminApp.getApps()[0];
    return cachedAdminApp;
  }

  let config: any = {};
  const configPath = path.join(process.cwd(), "firebase-applet-config.json");
  if (fs.existsSync(configPath)) {
    try {
      config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    } catch {}
  }

  const saKeyEnv =
    process.env.FIREBASE_SERVICE_ACCOUNT_KEY ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  const saPath = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  const localSaPath = path.join(process.cwd(), "service-account.json");
  const backendProjectId = process.env.FIREBASE_PROJECT_ID || config?.projectId;

  let serviceAccount: any = null;

  if (saKeyEnv) {
    try {
      serviceAccount = parseServiceAccount(saKeyEnv);
    } catch (err: any) {
      throw new Error(`Failed to parse FIREBASE_SERVICE_ACCOUNT_KEY: ${err?.message || err}`);
    }
  } else if (saPath && fs.existsSync(saPath)) {
    try {
      serviceAccount = parseServiceAccount(fs.readFileSync(saPath, "utf8"));
    } catch (err: any) {
      throw new Error(`Failed to read GOOGLE_APPLICATION_CREDENTIALS file: ${err?.message || err}`);
    }
  } else if (fs.existsSync(localSaPath)) {
    try {
      serviceAccount = parseServiceAccount(fs.readFileSync(localSaPath, "utf8"));
    } catch (err: any) {
      throw new Error(`Failed to read local service-account.json: ${err?.message || err}`);
    }
  }

  if (serviceAccount) {
    cachedAdminApp = adminApp.initializeApp({
      credential: adminApp.cert(serviceAccount),
      projectId: backendProjectId || serviceAccount.project_id,
      storageBucket: config?.storageBucket,
    });
    return cachedAdminApp;
  }

  // If no service account credential provided:
  // On Vercel / non-GCP production, strictly BLOCK ADC fallback!
  if (isVercelOrExternalProduction()) {
    throw new Error(
      "FIREBASE_SERVICE_ACCOUNT_KEY is not configured in Vercel environment variables. Please add FIREBASE_SERVICE_ACCOUNT_KEY with your Firebase Service Account JSON."
    );
  }

  // Allowed ONLY in Google Cloud / AI Studio dev container where GCP metadata service provides ADC
  if (backendProjectId) {
    cachedAdminApp = adminApp.initializeApp({
      projectId: backendProjectId,
      storageBucket: config?.storageBucket,
    });
  } else {
    cachedAdminApp = adminApp.initializeApp();
  }

  return cachedAdminApp;
}

/**
 * Returns the Firebase Firestore Admin DB instance.
 */
export async function getAdminDb(): Promise<any> {
  if (cachedAdminDb) return cachedAdminDb;

  const app = await getAdminApp();
  if (!app) return null;

  const adminFirestore = await import("firebase-admin/firestore");

  let config: any = {};
  const configPath = path.join(process.cwd(), "firebase-applet-config.json");
  if (fs.existsSync(configPath)) {
    try {
      config = JSON.parse(fs.readFileSync(configPath, "utf8"));
    } catch {}
  }

  const backendDbId = process.env.FIREBASE_DATABASE_ID || config?.firestoreDatabaseId;
  if (backendDbId) {
    cachedAdminDb = adminFirestore.getFirestore(app, backendDbId);
  } else {
    cachedAdminDb = adminFirestore.getFirestore(app);
  }
  return cachedAdminDb;
}

/**
 * Returns the Firebase Auth Admin instance.
 */
export async function getAdminAuth(): Promise<any> {
  if (cachedAdminAuth) return cachedAdminAuth;

  const app = await getAdminApp();
  if (!app) return null;

  const adminAuth = await import("firebase-admin/auth");
  cachedAdminAuth = adminAuth.getAuth(app);
  return cachedAdminAuth;
}
