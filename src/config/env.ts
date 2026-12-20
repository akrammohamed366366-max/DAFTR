import { BRAND } from './brand';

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
  VITE_ADMIN_EMAILS: import.meta.env.VITE_ADMIN_EMAILS,
  VITE_SUPPORT_WHATSAPP_NUMBER: import.meta.env.VITE_SUPPORT_WHATSAPP_NUMBER,
};

function cleanEnvValue(value: string | undefined): string {
  const trimmed = value?.trim() ?? '';
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'")))
  ) {
    return trimmed.slice(1, -1).trim();
  }
  return trimmed;
}

function validateEnv(values: Record<string, string | undefined>): {
  resolved: Record<RequiredEnvKey, string>;
  error: string | null;
} {
  const missing: RequiredEnvKey[] = [];
  const resolved = {} as Record<RequiredEnvKey, string>;

  for (const key of REQUIRED_KEYS) {
    const value = cleanEnvValue(values[key]);
    if (!value) {
      missing.push(key);
    }
    resolved[key] = value;
  }

  if (missing.length > 0) {
    return {
      resolved,
      error:
        `Missing required environment variable(s): ${missing.join(', ')}. ` +
        `Copy .env.example to .env and configure project "${BRAND.expectedFirebaseProjectId}" ` +
        '(use "(default)" for VITE_FIREBASE_DATABASE_ID).',
    };
  }

  if (resolved.VITE_FIREBASE_PROJECT_ID !== BRAND.expectedFirebaseProjectId) {
    return {
      resolved,
      error:
        `Invalid VITE_FIREBASE_PROJECT_ID "${resolved.VITE_FIREBASE_PROJECT_ID}". ` +
        `${BRAND.displayName} must connect only to Firebase project "${BRAND.expectedFirebaseProjectId}".`,
    };
  }

  return { resolved, error: null };
}

const validation = validateEnv(rawEnv);

const adminEmails = cleanEnvValue(rawEnv.VITE_ADMIN_EMAILS)
  .split(',')
  .map((email) => email.trim().toLowerCase())
  .filter(Boolean);
const supportWhatsappNumber = cleanEnvValue(rawEnv.VITE_SUPPORT_WHATSAPP_NUMBER);

export const envError: string | null = validation.error;

export const env = {
  firebase: {
    apiKey: validation.resolved.VITE_FIREBASE_API_KEY,
    authDomain: validation.resolved.VITE_FIREBASE_AUTH_DOMAIN,
    projectId: validation.resolved.VITE_FIREBASE_PROJECT_ID,
    storageBucket: validation.resolved.VITE_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: validation.resolved.VITE_FIREBASE_MESSAGING_SENDER_ID,
    appId: validation.resolved.VITE_FIREBASE_APP_ID,
  },
  firebaseDatabaseId: validation.resolved.VITE_FIREBASE_DATABASE_ID,
  adminEmails,
  supportWhatsappNumber,
} as const;
