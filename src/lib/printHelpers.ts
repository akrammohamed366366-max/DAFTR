import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { formatCairoDateTime, getCairoDayKey } from './dateCairo';
import { multiplyMoney, roundMoney } from './money';
import { PaymentMethod, TransactionItem } from '../types';

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function fileStamp(): string {
  return `${getCairoDayKey(new Date())}-${Date.now()}`;
}

async function shareHtmlFile(params: {
  filename: string;
  title: string;
  text?: string;
  html: string;
}): Promise<void> {
  const written = await Filesystem.writeFile({
    path: params.filename,
    data: params.html,
    directory: Directory.Cache,
    encoding: Encoding.UTF8,
    recursive: true,
  });

  await Share.share({
    title: params.title,
    text: params.text,
    url: written.uri,
    dialogTitle: params.title,
  });
}

function wrapHtmlDocument(params: {
  title: string;
  lang: 'ar' | 'en';
  receiptWidth?: boolean;
  bodyHtml: string;
}): string {
  const dir = params.lang === 'ar' ? 'rtl' : 'ltr';
  const pageRule = params.receiptWidth
    ? '@page { size: 80mm auto; margin: 4mm; }'
    : '@page { size: A4; margin: 14mm; }';
  const containerWidth = params.receiptWidth ? '72mm' : '100%';

  return `<!DOCTYPE html>
<html lang="${params.lang}" dir="${dir}">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';" />
<title>${escapeHtml(params.title)}</title>
<style>
  ${pageRule}
  * { box-sizing: border-box; }
  body {
    font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
    background: #FFFFFF;
    color: #000000;
    margin: 0 auto;
    padding: ${params.receiptWidth ? '8px' : '16px'};
    max-width: ${containerWidth};
    font-size: ${params.receiptWidth ? '11px' : '13px'};
    line-height: 1.45;
  }
  .header { border-bottom: 1px solid #000000; padding-bottom: 8px; margin-bottom: 12px; }
  .header-center { text-align: center; }
  .shop-name { font-size: ${params.receiptWidth ? '16px' : '18px'}; font-weight: 700; }
  .doc-title { font-size: ${params.receiptWidth ? '12px' : '14px'}; font-weight: 600; margin-top: 2px; }
  .meta { font-size: 11px; margin-top: 2px; font-variant-numeric: tabular-nums; }
  table { width: 100%; border-collapse: collapse; margin-top: 8px; }
  th, td { border: 1px solid #000000; padding: ${params.receiptWidth ? '4px' : '6px 8px'}; text-align: start; font-variant-numeric: tabular-nums; }
  th { background: #F5F5F5; font-weight: 600; font-size: ${params.receiptWidth ? '10px' : '12px'}; }
  .num { text-align: end; white-space: nowrap; }
  .center { text-align: center; }
  .section-title { font-size: 12px; font-weight: 700; margin: 14px 0 4px; }
  .total-row { border-top: 1px solid #000000; margin-top: 8px; padding-top: 6px; display: flex; justify-content: space-between; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; }
  .info-lines { font-size: 11px; margin-bottom: 8px; }
</style>
</head>
<body>
${params.bodyHtml}
</body>
</html>`;
}

export function printA4(): void {
  if (typeof document !== 'undefined') {
    delete document.body.dataset.printMode;
  }
  window.print();
}

export function printReceipt80mm(): void {
  if (typeof document !== 'undefined') {
    document.body.dataset.printMode = 'receipt';
    const cleanup = () => {
      delete document.body.dataset.printMode;
      window.removeEventListener('afterprint', cleanup);
    };
    window.addEventListener('afterprint', cleanup);
    setTimeout(cleanup, 3000);
  }
  window.print();
}

export function canNativeShare(): boolean {
  if (Capacitor.isNativePlatform()) return true;
  return typeof navigator !== 'undefined' && typeof navigator.share === 'function';
}

export async function shareTextSummary(title: string, text: string): Promise<void> {
  if (Capacitor.isNativePlatform()) {
    try {
      await Share.share({ title, text, dialogTitle: title });
    } catch {
      // Ignore user cancellation
    }
    return;
  }
  if (!canNativeShare()) return;
  try {
    await navigator.share({ title, text });
  } catch {
    // Ignore user cancellation
  }
}

function sanitizeWhatsAppText(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '')
    .slice(0, 1000);
}

export function buildWhatsAppSummaryUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(sanitizeWhatsAppText(text))}`;
}

export async function printOrShareReport(params: {
  lang: 'ar' | 'en';
  shopName: string;
  periodTitle: string;
  printDateLabel: string;
  printDate: string;
  textSummary: string;
  rows: Array<{ label: string; value: string }>;
  extraLines?: Array<{ label: string; value: string }>;
  topProductsTitle?: string;
  topProducts?: Array<{ name: string; qtyText: string; totalText: string }>;
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    printA4();
    return;
  }

  const rowsHtml = params.rows
    .map(
      (r) =>
        `<tr><td>${escapeHtml(r.label)}</td><td class="num">${escapeHtml(r.value)}</td></tr>`
    )
    .join('');

  const extraHtml =
    params.extraLines && params.extraLines.length > 0
      ? `<table><tbody>${params.extraLines
          .map(
            (r) =>
              `<tr><td>${escapeHtml(r.label)}</td><td class="num">${escapeHtml(r.value)}</td></tr>`
          )
          .join('')}</tbody></table>`
      : '';

  const topProductsHtml =
    params.topProducts && params.topProducts.length > 0 && params.topProductsTitle
      ? `<div class="section-title">${escapeHtml(params.topProductsTitle)}</div>
         <table>
           <tbody>
             ${params.topProducts
               .map(
                 (p, idx) => `<tr>
                   <td class="center" style="width:28px">${idx + 1}</td>
                   <td>${escapeHtml(p.name)}</td>
                   <td class="num">${escapeHtml(p.qtyText)}</td>
                   <td class="num">${escapeHtml(p.totalText)}</td>
                 </tr>`
               )
               .join('')}
           </tbody>
         </table>`
      : '';

  const html = wrapHtmlDocument({
    title: params.periodTitle,
    lang: params.lang,
    bodyHtml: `
      <div class="header">
        <div class="shop-name">${escapeHtml(params.shopName)}</div>
        <div class="doc-title">${escapeHtml(params.periodTitle)}</div>
        <div class="meta">${escapeHtml(params.printDateLabel)} ${escapeHtml(params.printDate)}</div>
      </div>
      <table>
        <tbody>${rowsHtml}</tbody>
      </table>
      ${extraHtml}
      ${topProductsHtml}
    `,
  });

  try {
    await shareHtmlFile({
      filename: `report-${fileStamp()}.html`,
      title: params.periodTitle,
      text: params.textSummary,
      html,
    });
  } catch {
    // Ignore cancellation
  }
}

export async function printOrShareLedger(params: {
  lang: 'ar' | 'en';
  shopName: string;
  ledgerTitle: string;
  partyName: string;
  partyPhone?: string;
  balanceLabel: string;
  balanceText: string;
  printDateLabel: string;
  printDate: string;
  textSummary: string;
  entries: Array<{
    typeLabel: string;
    dateStr: string;
    amountText: string;
    runningBalanceText: string;
  }>;
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    printA4();
    return;
  }

  const rowsHtml = params.entries
    .map(
      (entry) => `<tr>
        <td>
          <div>${escapeHtml(entry.typeLabel)}</div>
          <div class="meta">${escapeHtml(entry.dateStr)}</div>
        </td>
        <td class="num">
          <div><strong>${escapeHtml(entry.amountText)}</strong></div>
          <div class="meta">${escapeHtml(entry.runningBalanceText)}</div>
        </td>
      </tr>`
    )
    .join('');

  const html = wrapHtmlDocument({
    title: `${params.ledgerTitle}: ${params.partyName}`,
    lang: params.lang,
    bodyHtml: `
      <div class="header">
        <div class="shop-name">${escapeHtml(params.shopName)}</div>
        <div class="doc-title">${escapeHtml(params.ledgerTitle)}: ${escapeHtml(params.partyName)}${
      params.partyPhone ? ` • ${escapeHtml(params.partyPhone)}` : ''
    }</div>
        <div class="meta"><strong>${escapeHtml(params.balanceLabel)} ${escapeHtml(params.balanceText)}</strong></div>
        <div class="meta">${escapeHtml(params.printDateLabel)} ${escapeHtml(params.printDate)}</div>
      </div>
      <table>
        <tbody>${rowsHtml}</tbody>
      </table>
    `,
  });

  try {
    await shareHtmlFile({
      filename: `ledger-${fileStamp()}.html`,
      title: `${params.ledgerTitle}: ${params.partyName}`,
      text: params.textSummary,
      html,
    });
  } catch {
    // Ignore cancellation
  }
}

export async function printOrShareReceipt(params: {
  lang: 'ar' | 'en';
  shopName: string;
  receiptTitle: string;
  paymentLabel: string;
  customerLabel: string;
  partyName?: string;
  colItem: string;
  colQty: string;
  colTotal: string;
  grandTotalLabel: string;
  currency: string;
  items: TransactionItem[];
  total: number;
  paymentMethod: PaymentMethod;
  timestampMs: number;
  formatNum: (n: number) => string;
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    printReceipt80mm();
    return;
  }

  const dateStr = formatCairoDateTime(params.timestampMs, params.lang);
  const safeTotal = roundMoney(params.total);

  const rowsHtml = params.items
    .map(
      (item) => `<tr>
        <td>${escapeHtml(item.name)}</td>
        <td class="center">${escapeHtml(params.formatNum(item.qty))}</td>
        <td class="num">${escapeHtml(params.formatNum(multiplyMoney(item.price, item.qty)))}</td>
      </tr>`
    )
    .join('');

  const html = wrapHtmlDocument({
    title: params.receiptTitle,
    lang: params.lang,
    receiptWidth: true,
    bodyHtml: `
      <div class="header header-center">
        <div class="shop-name">${escapeHtml(params.shopName)}</div>
        <div class="doc-title">${escapeHtml(params.receiptTitle)}</div>
        <div class="meta">${escapeHtml(dateStr)}</div>
      </div>
      <div class="info-lines">
        <div>${escapeHtml(params.paymentLabel)}</div>
        ${
          params.partyName
            ? `<div>${escapeHtml(params.customerLabel)} ${escapeHtml(params.partyName)}</div>`
            : ''
        }
      </div>
      <table>
        <thead>
          <tr>
            <th>${escapeHtml(params.colItem)}</th>
            <th class="center">${escapeHtml(params.colQty)}</th>
            <th class="num">${escapeHtml(params.colTotal)}</th>
          </tr>
        </thead>
        <tbody>${rowsHtml}</tbody>
      </table>
      <div class="total-row">
        <span>${escapeHtml(params.grandTotalLabel)}</span>
        <span>${escapeHtml(params.formatNum(safeTotal))} ${escapeHtml(params.currency)}</span>
      </div>
    `,
  });

  try {
    await shareHtmlFile({
      filename: `receipt-${fileStamp()}.html`,
      title: params.receiptTitle,
      text: `${params.shopName} — ${params.receiptTitle}: ${params.formatNum(safeTotal)} ${params.currency}`,
      html,
    });
  } catch {
    // Ignore cancellation
  }
}
