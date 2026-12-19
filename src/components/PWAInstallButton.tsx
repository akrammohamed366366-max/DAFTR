import React, { useState } from 'react';
import { useT } from '../i18n';
import { usePWAInstall } from '../hooks/usePWAInstall';

export const PWAInstallButton: React.FC = () => {
  const { t } = useT();
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) return null;

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={() => void install()}
        className="min-h-[40px] px-4 rounded-md bg-light-primary text-light-on-primary text-[14px] font-semibold"
      >
        {t.settings.installApp}
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="min-h-[40px] px-4 rounded-md border border-light-outline-variant bg-light-surface-container-low text-light-on-surface text-[14px] font-semibold"
        >
          {t.settings.installIos}
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="w-full max-w-sm rounded-md border border-light-outline-variant bg-light-surface p-4 flex flex-col gap-3">
              <h3 className="text-[16px] font-bold text-light-on-surface">
                {t.settings.iosGuideTitle}
              </h3>
              <ol className="text-[14px] text-light-on-surface-variant flex flex-col gap-1 list-decimal ps-5">
                <li>{t.settings.iosGuideStep1}</li>
                <li>{t.settings.iosGuideStep2}</li>
              </ol>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="min-h-[40px] w-full rounded-md bg-light-primary text-light-on-primary text-[14px] font-semibold"
              >
                {t.settings.close}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
