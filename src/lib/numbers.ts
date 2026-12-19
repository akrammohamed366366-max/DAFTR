import { fromPiasters, toPiasters } from './money';

const ARABIC_INDIC_MAP: Record<string, string> = {
  '\u0660': '0',
  '\u0661': '1',
  '\u0662': '2',
  '\u0663': '3',
  '\u0664': '4',
  '\u0665': '5',
  '\u0666': '6',
  '\u0667': '7',
  '\u0668': '8',
  '\u0669': '9',
  '\u06F0': '0',
  '\u06F1': '1',
  '\u06F2': '2',
  '\u06F3': '3',
  '\u06F4': '4',
  '\u06F5': '5',
  '\u06F6': '6',
  '\u06F7': '7',
  '\u06F8': '8',
  '\u06F9': '9',
  '\u066B': '.', // Arabic decimal separator
  '\u066C': '', // Arabic thousands separator
  '\u060C': '.', // Arabic comma occasionally used as decimal separator
};

export const MAX_MONEY_AMOUNT = 999_999_999.99;
export const MAX_QUANTITY = 1_000_000;

/**
 * Convert Arabic-Indic (٠-٩) and Extended Arabic-Indic / Persian (۰-۹) digits
 * and Arabic decimal separators to standard Western ASCII digits.
 */
export function normalizeDigits(input: string): string {
  if (!input) return '';
  let out = '';
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    out += Object.prototype.hasOwnProperty.call(ARABIC_INDIC_MAP, ch)
      ? ARABIC_INDIC_MAP[ch]
      : ch;
  }
  return out;
}

/**
 * Clean a user-typed numeric string (handles Arabic-Indic digits, spaces,
 * comma thousands separators, and prevents invalid chars) while allowing empty/partial input.
 */
export function sanitizeNumericInput(raw: string, allowDecimal = true, allowNegative = false): string {
  let normalized = normalizeDigits(raw).trim();
  if (!normalized) return '';

  // Remove whitespace and stray commas if a dot is already present
  normalized = normalized.replace(/\s+/g, '');
  if (normalized.includes('.')) {
    normalized = normalized.replace(/,/g, '');
  } else if (allowDecimal) {
    // Single comma used as decimal separator -> dot; multiple commas -> thousands separators
    const commas = (normalized.match(/,/g) ?? []).length;
    if (commas === 1) {
      normalized = normalized.replace(',', '.');
    } else if (commas > 1) {
      normalized = normalized.replace(/,/g, '');
    }
  } else {
    normalized = normalized.replace(/,/g, '');
  }

  let result = '';
  let seenDot = false;
  for (let i = 0; i < normalized.length; i += 1) {
    const ch = normalized[i];
    if (ch >= '0' && ch <= '9') {
      result += ch;
    } else if (ch === '-' && allowNegative && result.length === 0) {
      result += ch;
    } else if (ch === '.' && allowDecimal && !seenDot) {
      seenDot = true;
      result += ch;
    }
  }
  return result;
}

/**
 * Parse a localized numeric string into a finite number, or NaN if invalid/empty.
 */
export function parseLocalizedNumber(raw: string | number): number {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) ? raw : NaN;
  }
  const cleaned = sanitizeNumericInput(raw, true, true);
  if (!cleaned || cleaned === '-' || cleaned === '.' || cleaned === '-.') {
    return NaN;
  }
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : NaN;
}

/**
 * Parse a non-negative monetary amount rounded strictly via integer piasters.
 */
export function parseMoneyInput(
  raw: string | number,
  options: { max?: number } = {}
): number {
  const num = parseLocalizedNumber(raw);
  if (!Number.isFinite(num) || num <= 0) return 0;
  const max = options.max ?? MAX_MONEY_AMOUNT;
  const clamped = Math.min(num, max);
  return fromPiasters(toPiasters(clamped));
}

/**
 * Parse a non-negative integer quantity, clamped to [0, max].
 */
export function parseQuantityInput(
  raw: string | number,
  options: { allowNegative?: boolean; min?: number; max?: number } = {}
): number {
  const num = parseLocalizedNumber(raw);
  if (!Number.isFinite(num)) return 0;
  const rounded = Math.round(num);
  const max = options.max ?? MAX_QUANTITY;
  const min = options.allowNegative ? (options.min ?? -max) : (options.min ?? 0);
  if (rounded < min) return min;
  if (rounded > max) return max;
  return rounded;
}

/**
 * Normalize phone input (convert Arabic-Indic digits, preserve leading + and digits).
 */
export function normalizePhoneInput(raw: string): string {
  const normalized = normalizeDigits(raw);
  return normalized.replace(/[^\d+\-\s()]/g, '').slice(0, 32);
}

/**
 * Create a client-side idempotent document ID (20 alphanumeric chars) for transactions.
 */
export function generateIdempotentId(): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const bytes = new Uint8Array(20);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let out = '';
  for (let i = 0; i < bytes.length; i += 1) {
    out += alphabet[bytes[i] % alphabet.length];
  }
  return out;
}
