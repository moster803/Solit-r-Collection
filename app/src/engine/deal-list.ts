/**
 * Compact lists of deal numbers, shipped as text inside the app's chunks (offline, no extra
 * request). Two forms, both with 6 bits per character (base64url alphabet):
 *
 * - bits: one bit per consecutive deal number ("is number n in the list?");
 * - steps: an ordered list, one character per entry = the distance to the entry before (1 … 64).
 */

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The deals that random games may come from ("Nur lösbare Spiele", GameModule.dealPool). */
export interface DealPool {
  has(seed: number): boolean;
  pick(random: () => number): number;
}

export function packBits(bits: readonly boolean[]): string {
  let out = '';
  for (let i = 0; i < bits.length; i += 6) {
    let v = 0;
    for (let k = 0; k < 6; k++) if (bits[i + k]) v |= 1 << k;
    out += DIGITS[v];
  }
  return out;
}

/** The deal numbers `first`, `first` + 1, … whose bit is set in `text` (at least one must be). */
export function bitPool(first: number, text: string): DealPool {
  const at = (i: number): boolean => i >= 0 && i < text.length * 6 && ((DIGITS.indexOf(text[Math.floor(i / 6)] as string) >> (i % 6)) & 1) === 1;
  return {
    has: (seed) => Number.isInteger(seed) && at(seed - first),
    pick(random) {
      const n = text.length * 6;
      let i = Math.floor(random() * n);
      // a sparse list needs a few tries (each hit is equally likely); the walk is only the way out
      for (let tries = 0; tries < 2000 && !at(i); tries++) i = Math.floor(random() * n);
      for (let steps = 0; steps < n && !at(i); steps++) i = (i + 1) % n;
      return first + i;
    },
  };
}

/** `numbers` ascending, all above `before`, neighbours at most 64 apart. */
export function packSteps(before: number, numbers: readonly number[]): string {
  let last = before;
  return numbers
    .map((n) => {
      const digit = DIGITS[n - last - 1];
      if (!digit) throw new Error(`step ${last} → ${n} does not fit into one character`);
      last = n;
      return digit;
    })
    .join('');
}

/** Entry `index` (from 0) of a list written by `packSteps`. */
export function stepAt(before: number, text: string, index: number): number {
  let n = before;
  for (let i = 0; i <= index; i++) n += DIGITS.indexOf(text[i] as string) + 1;
  return n;
}
