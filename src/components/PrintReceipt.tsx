import React from 'react';
import { useT } from '../i18n';
import { formatCairoDateTime } from '../lib/dateCairo';
import { multiplyMoney, roundMoney } from '../lib/money';
import { PaymentMethod, TransactionItem } from '../types';

export interface ReceiptData {
  shopName: string;
  items: TransactionItem[];
  total: number;
  paymentMethod: PaymentMethod;
  partyName?: string;
  timestampMs: number;
}

export const PrintReceipt: React.FC<{ data: ReceiptData | null }> = ({ data }) => {
  const { t, lang, formatNum } = useT();
  if (!data) return null;

  const dateStr = formatCairoDateTime(data.timestampMs, lang);

  return (
    <div className="print-receipt-only font-body text-black bg-white">
      <div className="text-center border-b border-black pb-2 mb-2">
        <div className="text-[16px] font-bold">{data.shopName}</div>
        <div className="text-[12px] font-semibold mt-0.5">{t.receipt.title}</div>
        <div className="text-[11px] tabular-nums mt-0.5">{dateStr}</div>
      </div>

      <div className="text-[11px] mb-2 flex flex-col gap-0.5">
        <div>
          {data.paymentMethod === 'cash' ? t.receipt.cash : t.receipt.credit}
        </div>
        {data.partyName && (
          <div>
            {t.receipt.customer} {data.partyName}
          </div>
        )}
      </div>

      <table className="w-full text-[11px] border-collapse">
        <thead>
          <tr>
            <th className="p-1 text-start">{t.receipt.item}</th>
            <th className="p-1 text-center">{t.receipt.qty}</th>
            <th className="p-1 text-end">{t.receipt.total}</th>
          </tr>
        </thead>
        <tbody>
          {data.items.map((item, idx) => (
            <tr key={`${item.productId}-${idx}`}>
              <td className="p-1 text-start">{item.name}</td>
              <td className="p-1 text-center tabular-nums">{formatNum(item.qty)}</td>
              <td className="p-1 text-end tabular-nums">
                {formatNum(multiplyMoney(item.price, item.qty))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="border-t border-black mt-2 pt-1.5 flex items-center justify-between text-[13px] font-bold tabular-nums">
        <span>{t.receipt.grandTotal}</span>
        <span>
          {formatNum(roundMoney(data.total))} {t.currency}
        </span>
      </div>
    </div>
  );
};
