import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { BRAND } from '../config/brand';
import { getCairoDayKey } from './dateCairo';
import { roundMoney } from './money';
import { Expense, LedgerTransaction, Party, Product, Shop } from '../types';

function todayFileStamp(): string {
  return getCairoDayKey(new Date());
}

function triggerDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function escapeCsvCell(value: string | number | boolean | undefined): string {
  let str = value === undefined || value === null ? '' : String(value);
  if (typeof value === 'string' && /^\s*[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function formatTxIso(ts?: { seconds: number } | null): string {
  if (!ts) return '';
  return new Date(ts.seconds * 1000).toISOString();
}

function buildJsonBackup(params: {
  shop: Shop | null;
  products: Product[];
  customers: Party[];
  suppliers: Party[];
  transactions: LedgerTransaction[];
  expenses: Expense[];
}): { filename: string; content: string } {
  const payload = {
    exportedAt: new Date().toISOString(),
    shop: params.shop,
    products: params.products,
    customers: params.customers,
    suppliers: params.suppliers,
    transactions: params.transactions,
    expenses: params.expenses,
  };
  return {
    filename: `merchant-ledger-backup-${todayFileStamp()}.json`,
    content: JSON.stringify(payload, null, 2),
  };
}

function buildTransactionsCsv(params: {
  transactions: LedgerTransaction[];
  customers: Party[];
  suppliers: Party[];
}): { filename: string; content: string } {
  const partyNames = new Map<string, string>();
  for (const c of params.customers) partyNames.set(c.id, c.name);
  for (const s of params.suppliers) partyNames.set(s.id, s.name);

  const header = [
    'id',
    'date',
    'type',
    'paymentMethod',
    'partyId',
    'partyName',
    'total',
    'cancelled',
    'note',
    'items',
  ].join(',');

  const rows = params.transactions.map((tx) => {
    const itemsText = tx.items
      .map(
        (i) =>
          `${i.name} x${Math.round(i.qty)} @${roundMoney(tx.type === 'sale' ? i.price : i.cost)}`
      )
      .join(' | ');
    return [
      escapeCsvCell(tx.id),
      escapeCsvCell(formatTxIso(tx.createdAt)),
      escapeCsvCell(tx.type),
      escapeCsvCell(tx.paymentMethod),
      escapeCsvCell(tx.partyId ?? ''),
      escapeCsvCell(tx.partyId ? partyNames.get(tx.partyId) ?? '' : ''),
      escapeCsvCell(roundMoney(tx.total)),
      escapeCsvCell(Boolean(tx.cancelled)),
      escapeCsvCell(tx.note ?? ''),
      escapeCsvCell(itemsText),
    ].join(',');
  });

  return {
    filename: `merchant-ledger-transactions-${todayFileStamp()}.csv`,
    content: `\uFEFF${[header, ...rows].join('\n')}`,
  };
}

export function downloadJsonBackup(params: {
  shop: Shop | null;
  products: Product[];
  customers: Party[];
  suppliers: Party[];
  transactions: LedgerTransaction[];
  expenses: Expense[];
}): void {
  const { filename, content } = buildJsonBackup(params);
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  triggerDownload(blob, filename);
}

export function downloadTransactionsCsv(params: {
  transactions: LedgerTransaction[];
  customers: Party[];
  suppliers: Party[];
}): void {
  const { filename, content } = buildTransactionsCsv(params);
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8' });
  triggerDownload(blob, filename);
}

export async function exportBackupFiles(params: {
  mode: 'both' | 'json' | 'csv';
  title?: string;
  shop: Shop | null;
  products: Product[];
  customers: Party[];
  suppliers: Party[];
  transactions: LedgerTransaction[];
  expenses: Expense[];
}): Promise<void> {
  if (!Capacitor.isNativePlatform()) {
    if (params.mode === 'json' || params.mode === 'both') {
      downloadJsonBackup(params);
    }
    if (params.mode === 'csv') {
      downloadTransactionsCsv(params);
    } else if (params.mode === 'both') {
      setTimeout(() => {
        downloadTransactionsCsv(params);
      }, 250);
    }
    return;
  }

  const filesToWrite: Array<{ filename: string; content: string }> = [];
  if (params.mode === 'json' || params.mode === 'both') {
    filesToWrite.push(buildJsonBackup(params));
  }
  if (params.mode === 'csv' || params.mode === 'both') {
    filesToWrite.push(buildTransactionsCsv(params));
  }

  const uris: string[] = [];
  for (const file of filesToWrite) {
    const written = await Filesystem.writeFile({
      path: file.filename,
      data: file.content,
      directory: Directory.Cache,
      encoding: Encoding.UTF8,
      recursive: true,
    });
    uris.push(written.uri);
  }

  const shareTitle = params.title ?? (params.shop?.name ? `${params.shop.name} Backup` : `${BRAND.displayName} Backup`);

  try {
    await Share.share({
      title: shareTitle,
      files: uris,
      dialogTitle: shareTitle,
    });
  } catch {
    // Ignore user cancellation
  }
}
