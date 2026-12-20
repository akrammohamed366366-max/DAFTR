# دفتر DAFTR

تطبيق ويب تقدمي (PWA) ثنائي اللغة (العربية / الإنجليزية) لإدارة المبيعات السريعة، المشتريات، المخزون، ديون العملاء والموردين، المصروفات، والتقارير اليومية والشهرية، مع دعم العمل دون اتصال (Offline-first) والمزامنة عبر Firebase Firestore، وتجهيز Android عبر Capacitor.

A bilingual (Arabic RTL / English LTR) Progressive Web App (PWA) for fast sales, purchases, inventory, customer/supplier debts, expenses, and daily/monthly reporting with offline-first sync powered by Firebase Firestore and Android packaging via Capacitor.

---

## التقنيات المستخدمة / Tech Stack

- **Frontend**: React 19, TypeScript, Vite 8, Tailwind CSS v4, React Router v7
- **Backend / Sync**: Firebase Authentication (Email/Password with verification link & Google), Cloud Firestore (multi-tab offline cache). *(`functions/` is optional legacy code and is not required or called by the active app.)*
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
   cd daftr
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
   cd daftr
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
5. **`.firebaserc`**: مضبوط افتراضياً على المشروع `daftr-123`.
6. **نشر القواعد والفهارس / Deploy Rules & Indexes**:
   ```bash
   firebase deploy --only firestore:rules,firestore:indexes
   ```
7. **إعداد صلاحيات المدير (Admin)**:
   - لا يتم تخزين بريد المدير داخل `firestore.rules`. لمنح حساب صلاحية `/admin`، أضف مستنداً في Firestore بالمسار `admins/{USER_UID}` أو عيّن Custom Claim بقيمة `{ admin: true }` عبر Admin SDK.
8. **التحقق من البريد الإلكتروني / Email Verification**:
   - يعتمد التطبيق حصرياً على **رابط التحقق الرسمي من Firebase Auth** (`sendEmailVerification`) — لا يحتاج إلى Cloud Functions أو مزوّد بريد خارجي أو رموز 6 أرقام.
   - تأكد من إضافة نطاق التطبيق (و`localhost` محلياً) داخل **Authentication → Settings → Authorized domains**.
   - بوابة الدخول تتحقق من `auth.currentUser.emailVerified` في الواجهة و`request.auth.token.email_verified == true` في `firestore.rules`. حسابات Google مُفعَّلة تلقائياً.
   - المجلد `functions/` اختياري وغير مستخدم في التدفق النشط.

---

## قائمة الاختبار اليدوي للتحقق بالبريد / Email Verification Manual Test Checklist

### بالعربية
- [ ] إنشاء حساب جديد بالبريد وكلمة المرور → تظهر شاشة التحقق من البريد وتُرسل رسالة الرابط (راجع مجلد الرسائل غير المرغوب فيها / Spam).
- [ ] التحقق من عدّاد «إعادة إرسال» لمدة 60 ثانية، وعدم السماح بإرسال جديد قبل انتهاء العدّاد.
- [ ] محاولة الوصول مباشرةً إلى `/` أو `/products` قبل التحقق → يتم توجيهك تلقائياً إلى شاشة التحقق، وترفض `firestore.rules` أي قراءة/كتابة.
- [ ] فتح رابط التحقق في البريد الإلكتروني ثم العودة إلى التطبيق → يكتشف التطبيق التفعيل تلقائياً (كل 3 ثوانٍ أو عند التركيز على النافذة) وينشئ المتجر/يدخل إلى الرئيسية.
- [ ] اختبار زر «تحققت، تابع» بعد الضغط على الرابط → ينفذ `reload()` و`getIdToken(true)` ثم ينقلك إلى الرئيسية.
- [ ] الضغط على «تغيير البريد» / تسجيل الخروج → يعيدك إلى شاشة الدخول.
- [ ] تسجيل الدخول بحساب Google → يدخل مباشرةً دون شاشة التحقق.

### In English
- [ ] Sign up with email & password → verify screen opens and Firebase sends the verification link email (check spam/junk folder).
- [ ] Confirm the **Resend** button shows a 60-second cooldown before allowing another send.
- [ ] Attempt to navigate directly to `/` or `/products` while unverified → redirected back to `/login` verify screen, and Firestore denies all reads/writes.
- [ ] Click the verification link in your inbox and return to the app → app auto-detects verification (every 3s or on window focus/visibility) and proceeds to shop creation / Home.
- [ ] Test **I verified, continue** after clicking the link → runs `reload()` + `getIdToken(true)` and enters Home.
- [ ] Click **Change email** / sign out → signs out cleanly and returns to the login form.
- [ ] Sign in with Google → bypasses verification screen and enters directly.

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
- القيم التي تبدأ بـ `VITE_` عامة بطبيعتها في المتصفح؛ الأمان الفعلي يعتمد على `firestore.rules` وFirebase Auth.
- راجع قواعد `firestore.rules` واختبرها باستخدام `npm run test:rules` قبل الإطلاق الواسع، وقيّد مفاتيح Firebase Web API من Google Cloud Console بنطاقاتك المصرح بها فقط.
