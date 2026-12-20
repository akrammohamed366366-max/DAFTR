# دفتر التاجر — Daftar Tajer (Merchant Ledger)

تطبيق ويب تقدمي (PWA) ثنائي اللغة (العربية / الإنجليزية) لإدارة المبيعات السريعة، المشتريات، المخزون، ديون العملاء والموردين، المصروفات، والتقارير اليومية والشهرية، مع دعم العمل دون اتصال (Offline-first) والمزامنة عبر Firebase Firestore، وتجهيز Android عبر Capacitor.

A bilingual (Arabic RTL / English LTR) Progressive Web App (PWA) for fast sales, purchases, inventory, customer/supplier debts, expenses, and daily/monthly reporting with offline-first sync powered by Firebase Firestore and Android packaging via Capacitor.

---

## التقنيات المستخدمة / Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router v7
- **Backend / Sync**: Firebase Authentication (Email/Password & Google), Cloud Firestore (multi-tab offline cache), Firebase Cloud Functions v2 (`functions/`), Firebase App Check (optional reCAPTCHA v3)
- **PWA**: `vite-plugin-pwa` (Workbox service worker, offline fallback page, install prompt)
- **Mobile**: Capacitor 7 (Android + MLKit barcode scanning)
- **Testing & Quality**: Vitest, `@firebase/rules-unit-testing`, `@firebase/eslint-plugin-security-rules`, TypeScript (`tsc --noEmit`)

---

## المتطلبات / Requirements

- **Node.js**: 20+ (22 recommended for CI/CD)
- **npm**: 10+
- **Firebase CLI**: `npm install -g firebase-tools` (for deploying rules, indexes, functions, and hosting)
- **Java 17+** *(optional, only required to run Firestore Emulator rules tests locally)*

---

## التشغيل المحلي / Local Setup

### بالعربية
1. استنسخ المستودع الخاص ثم ادخل إلى المجلد:
   ```bash
   git clone <REPO_URL>
   cd daftar-tajer
   ```
2. ثبّت الحزم:
   ```bash
   npm install
   ```
3. انسخ ملف المتغيرات النموذجي إلى `.env`:
   ```bash
   cp .env.example .env
   ```
4. املأ القيم داخل `.env` من إعدادات مشروعك في Firebase Console (انظر الجدول بالأسفل).
5. شغّل بيئة التطوير:
   ```bash
   npm run dev
   ```

### In English
1. Clone the private repository and enter the directory:
   ```bash
   git clone <REPO_URL>
   cd daftar-tajer
   ```
2. Install dependencies:
   ```bash
   npm install
   ```
3. Copy the environment template:
   ```bash
   cp .env.example .env
   ```
4. Fill in your Firebase project values inside `.env` (see table below).
5. Start the dev server:
   ```bash
   npm run dev
   ```

---

## الأوامر المتاحة / Available Scripts

| Script | Description (EN) | الوصف (AR) |
| --- | --- | --- |
| `npm run dev` | Start Vite dev server on port 3000 | تشغيل خادم التطوير على المنفذ 3000 |
| `npm run build` | Build production bundle into `dist/` (no source maps) | بناء نسخة الإنتاج داخل `dist/` بدون خرائط مصدر |
| `npm run preview` | Preview the built `dist/` bundle locally | معاينة نسخة الإنتاج محلياً |
| `npm run lint` | Run TypeScript type check (`tsc --noEmit`) | فحص الأنواع عبر TypeScript |
| `npm run lint:rules` | Lint `firestore.rules` with Firebase security ESLint plugin | فحص قواعد أمان Firestore |
| `npm test` | Run unit tests (Vitest) | تشغيل اختبارات الوحدة |
| `npm run test:rules` | Run Firestore security rules tests in emulator | تشغيل اختبارات قواعد Firestore في المحاكي |
| `npm run cap:sync` | Build and sync web bundle to Android Capacitor project | بناء ومزامنة المشروع مع أندرويد |
| `npm run cap:open` | Open the Android project in Android Studio | فتح مشروع أندرويد في Android Studio |

---

## إعداد Firebase / Firebase Setup Steps

1. **إنشاء مشروع / Create a project**: افتح [Firebase Console](https://console.firebase.google.com/) وأنشئ مشروعاً جديداً، ثم أضف تطبيق ويب (Web App) وانسخ قيم `firebaseConfig` إلى `.env`.
2. **تفعيل تسجيل الدخول / Enable Authentication**:
   - من **Build → Authentication → Sign-in method**:
     - فعّل **Email/Password** (البريد الإلكتروني وكلمة المرور).
     - فعّل **Google** وحدد بريد الدعم.
3. **النطاقات المصرح بها / Authorized domains**:
   - من **Authentication → Settings → Authorized domains**، أضف نطاق النشر الخاص بك (ومسار `localhost` للتجربة المحلية).
4. **إنشاء قاعدة بيانات Firestore / Create Firestore**:
   - من **Build → Firestore Database** أنشئ قاعدة البيانات (يفضل استخدام `(default)` أو تحديث `VITE_FIREBASE_DATABASE_ID` و`firebase.json` باسم القاعدة المخصصة إن وُجد).
5. **تحديث `.firebaserc`**: استبدل `YOUR_FIREBASE_PROJECT_ID` بمعرّف مشروعك الفعلي محلياً أو عبر `firebase use <PROJECT_ID>`.
6. **نشر القواعد والفهارس / Deploy Rules & Indexes**:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes
   ```
7. **إعداد صلاحيات المدير (Admin)**:
   - لا يتم تخزين بريد المدير داخل `firestore.rules`. لمنح حساب صلاحية `/admin`، أضف مستنداً في Firestore بالمسار `admins/{USER_UID}` أو عيّن Custom Claim بقيمة `{ admin: true }` عبر Admin SDK.
8. **تفعيل App Check (اختياري ومُوصى به / Optional & Recommended)**:
   - أنشئ مفتاح **reCAPTCHA v3** من [Google reCAPTCHA Admin](https://www.google.com/recaptcha/admin).
   - سجّل المفتاح في **Firebase Console → Build → App Check → Apps → Web app**.
   - ضع **Site Key** داخل `VITE_FIREBASE_APP_CHECK_SITE_KEY` في `.env` وفي GitHub Secrets.
9. **دوال التحقق بالبريد الإلكتروني (اختياري — يتطلب خطة Blaze / Optional Cloud Functions)**:
   ```bash
   cp functions/.env.example functions/.env
   firebase functions:secrets:set RESEND_API_KEY
   firebase deploy --only functions
   ```

---

## متغيرات البيئة / Environment Variables

> كل المتغيرات التي تبدأ بـ `VITE_` تُقرأ حصرياً من خلال `src/config/env.ts` وتُضمَّن داخل حزمة المتصفح العامة.

| Variable | Required | Classification | Description |
| --- | --- | --- | --- |
| `VITE_FIREBASE_API_KEY` | Yes | Public (browser bundle) | Firebase Web API key |
| `VITE_FIREBASE_AUTH_DOMAIN` | Yes | Public (browser bundle) | Firebase Auth domain (`<project>.firebaseapp.com`) |
| `VITE_FIREBASE_PROJECT_ID` | Yes | Public (browser bundle) | Firebase project ID |
| `VITE_FIREBASE_STORAGE_BUCKET` | Yes | Public (browser bundle) | Firebase storage bucket |
| `VITE_FIREBASE_MESSAGING_SENDER_ID` | Yes | Public (browser bundle) | Firebase sender ID |
| `VITE_FIREBASE_APP_ID` | Yes | Public (browser bundle) | Firebase web app ID |
| `VITE_FIREBASE_DATABASE_ID` | Yes | Public (browser bundle) | Firestore database ID (`(default)` or named DB) |
| `VITE_FIREBASE_APP_CHECK_SITE_KEY` | No | Public (browser bundle) | reCAPTCHA v3 site key for App Check |
| `VITE_ADMIN_EMAILS` | No | Public (UI gate only) | Comma-separated emails for showing `/admin` UI (not security enforcement) |
| `VITE_SUPPORT_WHATSAPP_NUMBER` | No | Public (browser bundle) | Support WhatsApp number (digits only, no `+`) |
| `RESEND_API_KEY` | Functions only | **Secret (NEVER in client)** | Stored via `firebase functions:secrets:set RESEND_API_KEY` |
| `FIREBASE_SERVICE_ACCOUNT` | CI/CD only | **Secret (NEVER in repo)** | Stored in GitHub Actions Secrets for Hosting deploy |

---

## النشر / Deployment

### النشر التلقائي عبر GitHub Actions / Automated Deploy
1. افتح مستودع GitHub → **Settings → Secrets and variables → Actions**.
2. أضف جميع الـ Secrets المذكورة في تعليقات `.github/workflows/deploy.yml` (بما فيها `FIREBASE_SERVICE_ACCOUNT` وكل متغيرات `VITE_*`).
3. أي دفع (push) إلى فرع `main` يشغّل `ci.yml` للتحقق و`deploy.yml` للبناء والنشر إلى Firebase Hosting.

### النشر اليدوي / Manual Deploy
```bash
npm run build
firebase deploy --only hosting,firestore:rules,firestore:indexes
```

---

## ملاحظة أمنية / Security Note

- **لا ترفع أبداً** ملف `.env` أو `firebase-applet-config.json` أو أي ملف Service Account JSON (`serviceAccountKey*.json` / `*-firebase-adminsdk-*.json`) إلى GitHub، حتى لو كان المستودع خاصاً (Private).
- القيم التي تبدأ بـ `VITE_` عامة بطبيعتها في المتصفح؛ الأمان الفعلي يعتمد على `firestore.rules` وFirebase Auth وApp Check.
- راجع قواعد `firestore.rules` واختبرها باستخدام `npm run test:rules` قبل الإطلاق الواسع، وقيّد مفاتيح Firebase Web API من Google Cloud Console بنطاقاتك المصرح بها فقط.
