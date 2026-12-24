/**
 * Compact lists of deal numbers, shipped as text inside the app's chunks (offline, no extra
 * request). Three forms, all with 6 bits per character (base64url alphabet):
 *
 * - bits: one bit per consecutive deal number ("is number n in the list?");
 * - steps: an ordered list, one character per entry = the distance to the entry before (1 … 64);
 * - gaps: a sparse list of ascending numbers, distances of any size (5 bits per character, the
 *   sixth = "goes on"): one character up to 32, two up to 1024, three up to 32,768.
 */

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';

/** The deals that random games may come from ("Schwierigkeit", "Nur lösbare Spiele"; GameModule.dealPool). */
export interface DealPool {
  has(seed: number): boolean;
  pick(random: () => number): number;
  /** The next deal of the list after `seed`, from the start again after the last (lists of a level). */
  after?(seed: number): number;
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

/** `numbers` ascending, all ≥ 1, no number twice. */
export function packGaps(numbers: readonly number[]): string {
  let out = '';
  let last = 0;
  for (const n of numbers) {
    let v = n - last - 1;
    if (!Number.isInteger(v) || v < 0) throw new Error(`gap ${last} → ${n}: not ascending`);
    last = n;
    for (; v >= 32; v >>= 5) out += DIGITS[32 | (v & 31)];
    out += DIGITS[v];
  }
  return out;
}

/** The numbers of a list written by `packGaps`, ascending. */
export function unpackGaps(text: string): number[] {
  const out: number[] = [];
  let last = 0;
  let v = 0;
  let shift = 0;
  for (const ch of text) {
    const digit = DIGITS.indexOf(ch);
    v |= (digit & 31) << shift;
    shift += 5;
    if (digit & 32) continue;
    out.push((last += v + 1));
    v = shift = 0;
  }
  return out;
}

/** The deals of a list written by `packGaps` (at least one). */
export function gapPool(text: string): DealPool {
  const list = unpackGaps(text);
  const set = new Set(list);
  return {
    has: (seed) => set.has(seed),
    pick: (random) => list[Math.min(list.length - 1, Math.floor(random() * list.length))] as number,
    after: (seed) => list.find((n) => n > seed) ?? (list[0] as number),
  };
}
