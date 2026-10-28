import type { IncomingMessage, ServerResponse } from 'http';
import fs from 'node:fs';
import path from 'node:path';
import { handleWebhook } from '../server/rake-company.mjs';

let database: any;
async function getDatabase() {
  if (database) return database;
  const config = JSON.parse(fs.readFileSync(path.join(process.cwd(), 'firebase-applet-config.json'), 'utf8'));
  const { getApps, initializeApp, cert } = await import('firebase-admin/app');
  const projectId = process.env.FIREBASE_PROJECT_ID || config.projectId;
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT_KEY || process.env.GOOGLE_APPLICATION_CREDENTIALS_JSON;
  let app = getApps().find(a => a.name === 'rake-company-import');
  if (!app) {
    if (!raw) throw new Error('firebase_credentials_not_configured');
    const serviceAccount = JSON.parse(raw);
    if (serviceAccount.project_id !== projectId) throw new Error('firebase_project_mismatch');
    app = initializeApp({ credential: cert(serviceAccount), projectId }, 'rake-company-import');
  }
  const { getFirestore } = await import('firebase-admin/firestore');
  const databaseId = process.env.FIREBASE_DATABASE_ID || config.firestoreDatabaseId;
  if (!databaseId) throw new Error('firebase_database_not_configured');
  database = getFirestore(app, databaseId);
  return database;
}
export default async function handler(req: IncomingMessage, res: ServerResponse) {
  return handleWebhook(req, res, { secret: process.env.RAKE_NAMU_WEBHOOK_SECRET, getDb: getDatabase });
}
