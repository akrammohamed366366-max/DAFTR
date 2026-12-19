import * as crypto from 'crypto';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore, Timestamp } from 'firebase-admin/firestore';
import { HttpsError, onCall } from 'firebase-functions/v2/https';
import { defineSecret, defineString } from 'firebase-functions/params';

// Named Firestore database matching firebase-applet-config.json
const FIRESTORE_DATABASE_ID =
  process.env.FIRESTORE_DATABASE_ID || 'ai-studio-ff0bf913-8546-4f43-9a9b-ca353d2fa9fb';

const app = getApps().length > 0 ? getApp() : initializeApp();
const db = getFirestore(app, FIRESTORE_DATABASE_ID);

// Stored in Firebase Secret Manager (never in client code)
const resendApiKey = defineSecret('RESEND_API_KEY');
// Sender email — replace with your verified Resend domain when moving to production
const resendFromEmail = defineString('RESEND_FROM_EMAIL', {
  default: 'دفتر التاجر <onboarding@resend.dev>',
});

const CODE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const COOLDOWN_MS = 60 * 1000; // 1 code per 60 seconds
const HOUR_WINDOW_MS = 60 * 60 * 1000; // 1 hour sliding window
const MAX_SENDS_PER_HOUR = 5;
const MAX_VERIFY_ATTEMPTS = 5;

interface EmailCodeDoc {
  codeHash: string;
  salt: string;
  expiresAt: Timestamp;
  attempts: number;
  lastSentAt: Timestamp;
  sentTimestamps?: Timestamp[];
}

function hashCode(salt: string, code: string): string {
  return crypto.createHash('sha256').update(`${salt}:${code}`, 'utf8').digest('hex');
}

function hashesMatchConstantTime(computedHex: string, storedHex: string): boolean {
  if (
    typeof storedHex !== 'string' ||
    !/^[0-9a-f]{64}$/i.test(storedHex) ||
    computedHex.length !== storedHex.length
  ) {
    return false;
  }
  const a = Buffer.from(computedHex, 'hex');
  const b = Buffer.from(storedHex, 'hex');
  if (a.length !== b.length) {
    return false;
  }
  return crypto.timingSafeEqual(a, b);
}

function buildPlainEmailText(code: string): string {
  return [
    'دفتر التاجر - رمز تأكيد البريد الإلكتروني',
    '',
    `رمز التحقق الخاص بك هو: ${code}`,
    'هذا الرمز صالح لمدة 10 دقائق فقط.',
    'إذا لم تطلب هذا الرمز، يرجى تجاهل هذه الرسالة.',
    '',
    '----------------------------------------',
    '',
    'Merchant Ledger - Email Verification Code',
    '',
    `Your verification code is: ${code}`,
    'This code expires in 10 minutes.',
    'If you did not request this code, please ignore this email.',
  ].join('\n');
}

async function sendViaResend(toEmail: string, code: string, apiKey: string): Promise<void> {
  const from = resendFromEmail.value().trim();
  const response = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from,
      to: [toEmail],
      subject: `رمز التحقق: ${code} | Verification code: ${code}`,
      text: buildPlainEmailText(code),
    }),
  });

  if (!response.ok) {
    const bodyText = await response.text().catch(() => '');
    throw new Error(`Resend API error (${response.status}): ${bodyText.slice(0, 300)}`);
  }
}

type SendTxResult =
  | { status: 'cooldown'; retryAfterSeconds: number }
  | { status: 'hourly-limit'; retryAfterSeconds: number }
  | { status: 'already-verified' }
  | { status: 'created'; previousDoc: EmailCodeDoc | null };

export const sendVerificationCode = onCall(
  {
    region: 'us-central1',
    secrets: [resendApiKey],
    timeoutSeconds: 30,
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Authentication required.', {
        reason: 'unauthenticated',
      });
    }

    const uid = request.auth.uid;
    const email = request.auth.token.email;

    if (!email || typeof email !== 'string') {
      throw new HttpsError('failed-precondition', 'User account has no email address.', {
        reason: 'no-email',
      });
    }

    if (request.auth.token.email_verified === true) {
      throw new HttpsError('failed-precondition', 'Email is already verified.', {
        reason: 'already-verified',
      });
    }

    // Confirm latest Auth status in case the user just clicked a verification link
    const authUser = await getAuth(app).getUser(uid);
    if (authUser.emailVerified) {
      throw new HttpsError('failed-precondition', 'Email is already verified.', {
        reason: 'already-verified',
      });
    }

    const code = crypto.randomInt(0, 1000000).toString().padStart(6, '0');
    const salt = crypto.randomBytes(16).toString('hex');
    const codeHash = hashCode(salt, code);

    const codeRef = db.collection('emailCodes').doc(uid);
    const userRef = db.collection('users').doc(uid);

    const nowMs = Date.now();
    const nowTs = Timestamp.fromMillis(nowMs);
    const expiresTs = Timestamp.fromMillis(nowMs + CODE_TTL_MS);

    const txResult = await db.runTransaction<SendTxResult>(async (tx) => {
      const [userSnap, codeSnap] = await Promise.all([tx.get(userRef), tx.get(codeRef)]);

      if (userSnap.exists && userSnap.data()?.emailVerifiedByCode === true) {
        return { status: 'already-verified' };
      }

      const previousDoc = codeSnap.exists ? (codeSnap.data() as EmailCodeDoc) : null;

      if (previousDoc) {
        const lastSentMs = previousDoc.lastSentAt?.toMillis?.() ?? 0;
        const elapsedSinceLast = nowMs - lastSentMs;
        if (elapsedSinceLast < COOLDOWN_MS) {
          return {
            status: 'cooldown',
            retryAfterSeconds: Math.max(1, Math.ceil((COOLDOWN_MS - elapsedSinceLast) / 1000)),
          };
        }

        const recentSends = (previousDoc.sentTimestamps ?? [])
          .filter((ts) => ts && typeof ts.toMillis === 'function')
          .filter((ts) => nowMs - ts.toMillis() < HOUR_WINDOW_MS)
          .sort((a, b) => a.toMillis() - b.toMillis());

        if (recentSends.length >= MAX_SENDS_PER_HOUR) {
          const oldestMs = recentSends[0].toMillis();
          return {
            status: 'hourly-limit',
            retryAfterSeconds: Math.max(1, Math.ceil((HOUR_WINDOW_MS - (nowMs - oldestMs)) / 1000)),
          };
        }

        const nextSentTimestamps = [...recentSends, nowTs];
        tx.set(codeRef, {
          codeHash,
          salt,
          expiresAt: expiresTs,
          attempts: 0,
          lastSentAt: nowTs,
          sentTimestamps: nextSentTimestamps,
        });
        return { status: 'created', previousDoc };
      }

      tx.set(codeRef, {
        codeHash,
        salt,
        expiresAt: expiresTs,
        attempts: 0,
        lastSentAt: nowTs,
        sentTimestamps: [nowTs],
      });
      return { status: 'created', previousDoc: null };
    });

    if (txResult.status === 'already-verified') {
      throw new HttpsError('failed-precondition', 'Email is already verified.', {
        reason: 'already-verified',
      });
    }

    if (txResult.status === 'cooldown') {
      throw new HttpsError('resource-exhausted', 'Please wait before requesting another code.', {
        reason: 'cooldown',
        retryAfterSeconds: txResult.retryAfterSeconds,
      });
    }

    if (txResult.status === 'hourly-limit') {
      throw new HttpsError('resource-exhausted', 'Hourly verification code limit reached.', {
        reason: 'hourly-limit',
        retryAfterSeconds: txResult.retryAfterSeconds,
      });
    }

    try {
      const apiKey = resendApiKey.value();
      if (!apiKey) {
        throw new Error('RESEND_API_KEY secret is not configured.');
      }
      await sendViaResend(email, code, apiKey);
    } catch (error) {
      // Restore previous rate-limit state so a transient email failure does not lock out the user
      try {
        if (txResult.previousDoc) {
          await codeRef.set(txResult.previousDoc);
        } else {
          await codeRef.delete();
        }
      } catch {
        // Ignore rollback failure
      }
      console.error('sendVerificationCode delivery failed:', error instanceof Error ? error.message : String(error));
      throw new HttpsError('internal', 'Failed to send verification email.', {
        reason: 'email-send-failed',
      });
    }

    return {
      sent: true,
      expiresInSeconds: Math.floor(CODE_TTL_MS / 1000),
      cooldownSeconds: Math.floor(COOLDOWN_MS / 1000),
    };
  }
);

type VerifyTxResult =
  | { status: 'already-verified' }
  | { status: 'verified' }
  | { status: 'expired' }
  | { status: 'too-many-attempts' }
  | { status: 'wrong-code'; remainingAttempts: number };

export const verifyEmailCode = onCall(
  {
    region: 'us-central1',
    timeoutSeconds: 30,
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Authentication required.', {
        reason: 'unauthenticated',
      });
    }

    const rawCode = typeof request.data?.code === 'string' ? request.data.code.trim() : '';
    if (!/^\d{6}$/.test(rawCode)) {
      throw new HttpsError('invalid-argument', 'Verification code must be 6 digits.', {
        reason: 'invalid-format',
      });
    }

    const uid = request.auth.uid;
    const email = request.auth.token.email ?? '';
    const codeRef = db.collection('emailCodes').doc(uid);
    const userRef = db.collection('users').doc(uid);
    const nowMs = Date.now();

    // Return a result object instead of throwing inside the transaction so deletes/attempt increments commit
    const txResult = await db.runTransaction<VerifyTxResult>(async (tx) => {
      const [userSnap, codeSnap] = await Promise.all([tx.get(userRef), tx.get(codeRef)]);

      if (userSnap.exists && userSnap.data()?.emailVerifiedByCode === true) {
        if (codeSnap.exists) {
          tx.delete(codeRef);
        }
        return { status: 'already-verified' };
      }

      if (!codeSnap.exists) {
        return { status: 'expired' };
      }

      const data = codeSnap.data() as Partial<EmailCodeDoc>;
      const expiresMs = data.expiresAt?.toMillis?.() ?? 0;

      if (!expiresMs || expiresMs <= nowMs) {
        tx.delete(codeRef);
        return { status: 'expired' };
      }

      const currentAttempts = typeof data.attempts === 'number' ? data.attempts : 0;
      if (currentAttempts >= MAX_VERIFY_ATTEMPTS) {
        tx.delete(codeRef);
        return { status: 'too-many-attempts' };
      }

      const salt = typeof data.salt === 'string' ? data.salt : '';
      const storedHash = typeof data.codeHash === 'string' ? data.codeHash : '';
      const computedHash = hashCode(salt, rawCode);

      if (!hashesMatchConstantTime(computedHash, storedHash)) {
        const nextAttempts = currentAttempts + 1;
        if (nextAttempts >= MAX_VERIFY_ATTEMPTS) {
          tx.delete(codeRef);
          return { status: 'too-many-attempts' };
        }
        tx.update(codeRef, { attempts: nextAttempts });
        return {
          status: 'wrong-code',
          remainingAttempts: MAX_VERIFY_ATTEMPTS - nextAttempts,
        };
      }

      tx.set(
        userRef,
        {
          emailVerifiedByCode: true,
          verifiedEmail: email,
          verifiedAt: FieldValue.serverTimestamp(),
        },
        { merge: true }
      );
      tx.delete(codeRef);
      return { status: 'verified' };
    });

    if (txResult.status === 'verified' || txResult.status === 'already-verified') {
      return { verified: true };
    }

    if (txResult.status === 'expired') {
      throw new HttpsError('deadline-exceeded', 'Verification code has expired or does not exist.', {
        reason: 'expired',
      });
    }

    if (txResult.status === 'too-many-attempts') {
      throw new HttpsError('resource-exhausted', 'Too many failed attempts. Request a new code.', {
        reason: 'too-many-attempts',
      });
    }

    throw new HttpsError('invalid-argument', 'Incorrect verification code.', {
      reason: 'wrong-code',
      remainingAttempts: txResult.remainingAttempts,
    });
  }
);
