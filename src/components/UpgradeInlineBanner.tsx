import React from 'react';
import { Link } from 'react-router-dom';
import { useShop } from '../context/ShopContext';
import { useT } from '../i18n';

interface UpgradeInlineBannerProps {
  message: string;
  targetPlan?: 'pro' | 'business';
  onUpgradeClick?: () => void;
}

export const UpgradeInlineBanner: React.FC<UpgradeInlineBannerProps> = ({
  message,
  targetPlan = 'pro',
  onUpgradeClick,
}) => {
  const { t } = useT();
  const { isOwner } = useShop();

  return (
    <div
      role="status"
      className="border border-light-outline-variant rounded-md bg-light-surface-container-low px-3 py-2 flex items-center justify-between gap-2 no-print"
    >
      <span className="font-label text-[12px] font-medium text-light-on-surface">
        {message}
      </span>
      {isOwner &&
        (onUpgradeClick ? (
          <button
            type="button"
            onClick={onUpgradeClick}
            className="min-h-[44px] px-3 rounded-md bg-light-primary text-light-on-primary font-label text-[12px] font-semibold shrink-0"
          >
            {t.plans.upgradeBtn}
          </button>
        ) : (
          <Link
            to={`/settings?upgrade=${targetPlan}`}
            className="min-h-[44px] px-3 rounded-md bg-light-primary text-light-on-primary font-label text-[12px] font-semibold inline-flex items-center justify-center shrink-0"
          >
            {t.plans.upgradeBtn}
          </Link>
        ))}
    </div>
  );
};
