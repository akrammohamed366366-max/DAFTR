/**
 * Integer-piaster money helpers to eliminate IEEE-754 floating-point drift.
 * 1 EGP = 100 piasters.
 */
export function toPiasters(amount: number): number {
  if (!Number.isFinite(amount)) return 0;
  return Math.round(amount * 100);
}

export function fromPiasters(piasters: number): number {
  if (!Number.isFinite(piasters)) return 0;
  return Math.round(piasters) / 100;
}

export function roundMoney(amount: number): number {
  return fromPiasters(toPiasters(amount));
}

export function multiplyMoney(unitAmount: number, qty: number): number {
  return fromPiasters(toPiasters(unitAmount) * Math.round(qty));
}

export function addMoney(a: number, b: number): number {
  return fromPiasters(toPiasters(a) + toPiasters(b));
}

export function subMoney(a: number, b: number): number {
  return fromPiasters(toPiasters(a) - toPiasters(b));
}
