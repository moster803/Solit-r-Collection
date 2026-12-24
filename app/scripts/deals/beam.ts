/** What the level generator's players for Spider and Yukon (games/spider.ts, games/yukon.ts) share. */

/**
 * The cut of both games: the easiest, the middle and the hardest tenth of the winnable deals. There are deals
 * enough for tenths instead of fifths, and the levels lie further apart: with the fifth around the average
 * (`bandsAround`) someone who follows the app's hints would win Leicht and Mittel in Yukon about equally often.
 */
export const TENTHS = { easy: [0, 0.1], medium: [0.45, 0.55], hard: [0.9, 1] } as const;

/** A face-down card as the blind player sees it: it goes nowhere and nothing goes onto it. */
export const UNKNOWN = 60;

/** Two 32-bit hashes of a column's cards. Summed over the columns they name a board, whatever the order of the columns. */
export function hashColumn(down: readonly number[], up: readonly number[]): [number, number] {
  let x = 0x811c9dc5;
  let y = 0x9e3779b9;
  const mix = (v: number): void => {
    x = Math.imul(x ^ v, 0x01000193);
    y = Math.imul(y ^ (v + 101), 0x5bd1e995);
    y ^= y >>> 15;
  };
  for (const c of down) mix(c + 1);
  mix(99); // between the face-down and the face-up cards
  for (const c of up) mix(c + 1);
  x ^= x >>> 16;
  x = Math.imul(x, 0x85ebca6b);
  y ^= y >>> 16;
  y = Math.imul(y, 0xc2b2ae35);
  return [x ^ (x >>> 13), y ^ (y >>> 16)];
}

/** 53-bit key of two hashes. */
export const keyOf = (ha: number, hb: number): number => (ha >>> 0) * 2097152 + (hb >>> 11);

/** Boards already seen, as two hashes each (open addressing; grows; `clear` empties it at once). */
export class Seen {
  private a = new Int32Array(1 << 12);
  private b = new Int32Array(1 << 12);
  private at = new Int32Array(1 << 12);
  private stamp = 1;
  private n = 0;

  clear(): this {
    this.stamp++;
    this.n = 0;
    return this;
  }

  /** False when the board was there. */
  add(ha: number, hb: number): boolean {
    if (this.n * 2 > this.a.length) this.grow();
    const mask = this.a.length - 1;
    let i = (ha ^ (hb >>> 9)) & mask;
    for (; this.at[i] === this.stamp; i = (i + 1) & mask) if (this.a[i] === ha && this.b[i] === hb) return false;
    this.n++;
    this.at[i] = this.stamp;
    this.a[i] = ha;
    this.b[i] = hb;
    return true;
  }

  private grow(): void {
    const { a, b, at } = this;
    this.a = new Int32Array(a.length * 4);
    this.b = new Int32Array(a.length * 4);
    this.at = new Int32Array(a.length * 4);
    this.n = 0;
    for (let i = 0; i < a.length; i++) if (at[i] === this.stamp) this.add(a[i] as number, b[i] as number);
  }
}

let sorted = new Float64Array(1 << 12);

/** The places of the `n` highest `values`, highest first (ties: the earlier ones). */
export function highest(values: readonly number[], n: number): number[] {
  let least = -Infinity;
  if (values.length > n) {
    if (values.length > sorted.length) sorted = new Float64Array(2 * values.length);
    const v = sorted.subarray(0, values.length);
    v.set(values);
    least = v.sort()[values.length - n] as number;
  }
  const out: number[] = [];
  for (let i = 0; i < values.length; i++) if ((values[i] as number) >= least) out.push(i);
  return out.sort((x, y) => (values[y] as number) - (values[x] as number)).slice(0, n);
}
