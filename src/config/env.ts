/**
 * Single source of truth for all client-side environment variables.
 *
 * IMPORTANT: Only variables prefixed with VITE_ are exposed by Vite to the browser
 * bundle. Never put server secrets (such as RESEND_API_KEY, GEMINI_API_KEY, or
 * Firebase Admin service account JSON) in VITE_* variables or client code.
 */

type RequiredEnvKey =
  | 'VITE_FIREBASE_API_KEY'
  | 'VITE_FIREBASE_AUTH_DOMAIN'
  | 'VITE_FIREBASE_PROJECT_ID'
  | 'VITE_FIREBASE_STORAGE_BUCKET'
  | 'VITE_FIREBASE_MESSAGING_SENDER_ID'
  | 'VITE_FIREBASE_APP_ID'
  | 'VITE_FIREBASE_DATABASE_ID';

const REQUIRED_KEYS: readonly RequiredEnvKey[] = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_STORAGE_BUCKET',
  'VITE_FIREBASE_MESSAGING_SENDER_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_FIREBASE_DATABASE_ID',
];

const rawEnv: Record<string, string | undefined> = {
  VITE_FIREBASE_API_KEY: import.meta.env.VITE_FIREBASE_API_KEY,
  VITE_FIREBASE_AUTH_DOMAIN: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  VITE_FIREBASE_PROJECT_ID: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  VITE_FIREBASE_STORAGE_BUCKET: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  VITE_FIREBASE_MESSAGING_SENDER_ID: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  VITE_FIREBASE_APP_ID: import.meta.env.VITE_FIREBASE_APP_ID,
  VITE_FIREBASE_DATABASE_ID: import.meta.env.VITE_FIREBASE_DATABASE_ID,
  VITE_FIREBASE_APP_CHECK_SITE_KEY: import.meta.env.VITE_FIREBASE_APP_CHECK_SITE_KEY,
  VITE_ADMIN_EMAILS: import.meta.env.VITE_ADMIN_EMAILS,
  VITE_SUPPORT_WHATSAPP_NUMBER: import.meta.env.VITE_SUPPORT_WHATSAPP_NUMBER,
};

function readRequiredEnv(values: Record<string, string | undefined>): Record<RequiredEnvKey, string> {
  const missing: RequiredEnvKey[] = [];
  const resolved = {} as Record<RequiredEnvKey, string>;

  for (const key of REQUIRED_KEYS) {
    const value = values[key]?.trim();
    if (!value) {
      missing.push(key);
    } else {
      resolved[key] = value;
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing required environment variable(s): ${missing.join(', ')}. ` +
        'Copy .env.example to .env and fill in the required values (for standard Firestore, set VITE_FIREBASE_DATABASE_ID="(default)").'
    );
  }

  return resolved;
}

const required = readRequiredEnv(rawEnv);

const appCheckSiteKey = rawEnv.VITE_FIREBASE_APP_CHECK_SITE_KEY?.trim() || '';
const adminEmails = (rawEnv.VITE_ADMIN_EMAILS || '')
  .split(',')
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);
const supportWhatsappNumber = (rawEnv.VITE_SUPPORT_WHATSAPP_NUMBER || '').trim();

export const env = {
  firebase: {
    apiKey: required.VITE_FIREBASE_API_KEY,
    authDomain: required.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: required.VITE_FIREBASE_PROJECT_ID,
    storageBucket: required.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: required.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: required.VITE_FIREBASE_APP_ID,
  },
  firebaseDatabaseId: required.VITE_FIREBASE_DATABASE_ID,
  appCheckSiteKey,
  adminEmails,
  supportWhatsappNumber,
} as const;
