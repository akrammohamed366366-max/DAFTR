import { createRoot } from 'react-dom/client';
import { BRAND } from './config/brand';
import { envError } from './config/env';
import { runLegacyStorageMigration } from './lib/storageMigration';
import './index.css';

runLegacyStorageMigration();

const rootEl = document.getElementById('root')!;
const root = createRoot(rootEl);

if (envError) {
  root.render(
    <div
      dir="rtl"
      className="min-h-screen bg-light-surface text-light-on-surface flex flex-col max-w-md mx-auto md:border-x md:border-light-outline-variant"
    >
      <header className="bg-light-primary text-light-on-primary px-4 py-3.5 font-headline text-[16px] font-bold">
        {BRAND.displayName}
      </header>
      <main className="flex-1 p-4 flex flex-col justify-center gap-3">
        <h1 className="font-headline text-[18px] font-bold text-light-on-surface">
          خطأ في إعدادات Firebase
        </h1>
        <p className="text-[14px] leading-relaxed text-light-on-surface-variant">
          تعذّر تشغيل {BRAND.displayName} لأن إعدادات الاتصال بالمشروع غير صحيحة أو غير مكتملة.
          تأكّد من ضبط متغيرات البيئة على المشروع{' '}
          <strong dir="ltr">{BRAND.expectedFirebaseProjectId}</strong>.
        </p>
        <pre
          dir="ltr"
          className="text-[12px] leading-relaxed bg-light-surface-container-low border border-light-outline-variant rounded-md p-3 whitespace-pre-wrap break-words text-light-on-surface"
        >
          {envError}
        </pre>
      </main>
    </div>
  );
} else {
  void import('./App.tsx').then(({ default: App }) => {
    root.render(<App />);
  });
}
