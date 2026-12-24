/**
 * Mini board: a small, static picture of a saved position for the launcher's
 * "Weiterspielen" card (design.md §4: "a live SVG thumbnail of the current position").
 *
 * DOM-free. `miniBoard()` lays the saved piles out with the real layout engine (same fans,
 * same compression as the board) in a virtual box of `width` × `height` units; `miniBoardSvg()`
 * turns that into ONE SVG string: plain rects, a rank and a suit per visible card, the
 * card back as one <use>d group. No card elements, no images, so it costs a few ms.
 * Colours come from CSS classes (theme tokens, see .mini in styles/launcher.css), so the
 * picture follows Kiefer / Salbei and the 4-colour presets without being rebuilt.
 */

import { faceOf, rankOf, suitOf, type CardId, type FaceTable, type Suit } from '../engine/card';
import type { LayoutSpec, PileKind } from '../engine/pile';
import type { GameState, PileId } from '../engine/state';
import { computeLayout, coveredCards, type LayoutTuning } from './layout-engine';

export interface SavedBoard {
  piles: Record<PileId, number[]>;
  /** '0'/'1' per card id. */
  faceUp: string;
}

export interface MiniCard {
  card: CardId;
  /** Displayed face (= card unless the game has a face table, e.g. 1-suit Spider). */
  face: CardId;
  x: number;
  y: number;
  up: boolean;
  /** So little of it shows under the next card that it gets no index (BARE_STEP). */
  bare?: boolean;
  /** Last card of its pile and not lying under another pile's card: fully visible (gets the big centre pip). */
  top: boolean;
}

export interface MiniSlot {
  pile: PileId;
  kind: PileKind;
  x: number;
  y: number;
  /**
   * Empty fixed-suit foundation (`emptyHint: 'suit'` + `PileSpec.suit`, FreeCell): the faint suit
   * symbol it shows, as on the real board. Absent when the pile holds cards (they cover it).
   */
  suit?: Suit;
}

export interface MiniBoard {
  width: number;
  height: number;
  cw: number;
  ch: number;
  r: number;
  slots: MiniSlot[];
  /** Visible cards in paint order (bottom first). Cards lying exactly under another are left out. */
  cards: MiniCard[];
  /** Cards on foundation piles / all cards on the board. */
  foundationCards: number;
  totalCards: number;
  /** Cards on tableau piles (quick games: what is left to clear, GameShelf.progressUnit 'cleared'). */
  tableauCards: number;
  /** Lowest edge of any slot or card, plus the padding (≤ height). */
  contentBottom: number;
  /** Top of the highest tableau slot (height when there is none). */
  tableauTop: number;
}

/** A card with less of it showing than this (in card widths) gets no index: half a number reads worse than none (long Yukon columns). */
const BARE_STEP = 0.26;

/** The index needs less room at this size than on the real board (only the rank is drawn). */
const MINI_TUNING: Partial<LayoutTuning> = { maxCardWidth: 1000, minCardWidth: 4, minUpStep: 0.2, minDownStep: 0.06, indexCap: 0.3, bigIndexCap: 0.3, indexPad: 1 };

/** `faces` = the game's face table for the saved options (GameShelf.faces), if it has one. */
export function miniBoard(spec: LayoutSpec, board: SavedBoard, width: number, height: number, leftHanded = false, faces?: FaceTable): MiniBoard {
  const faceUp = new Uint8Array(board.faceUp.length);
  for (let i = 0; i < faceUp.length; i++) faceUp[i] = board.faceUp.charCodeAt(i) === 49 ? 1 : 0;
  const piles: Record<PileId, CardId[]> = {};
  for (const p of spec.piles) piles[p.id] = (board.piles[p.id] ?? []).slice();
  const s: GameState = { piles, faceUp, counters: {}, moves: 0, timeMs: 0, started: true, won: false };
  const pad = Math.max(2, width * 0.02);
  const L = computeLayout(spec, s, { width, height, padX: pad, padTop: pad, padBottom: pad }, { ...MINI_TUNING, leftHanded });

  // overlapping layouts (pyramid, peaks): a covered top card shows no centre pip, like on the board
  const covered = coveredCards(L, s);
  const slots: MiniSlot[] = [];
  const cards: MiniCard[] = [];
  let foundationCards = 0;
  let totalCards = 0;
  let tableauCards = 0;
  for (const [id, g] of L.piles) {
    // pyramid and peak positions (PileSpec.noSlot) draw no outline; covered cards are drawn first
    // (pile order), the covering ones on top
    const ids = piles[id] ?? [];
    if (!g.spec.noSlot) {
      const sl: MiniSlot = { pile: id, kind: g.spec.kind, x: g.slot.x, y: g.slot.y };
      if (g.spec.emptyHint === 'suit' && g.spec.suit !== undefined && !ids.length) sl.suit = g.spec.suit;
      slots.push(sl);
    }
    totalCards += ids.length;
    if (g.spec.kind === 'foundation') foundationCards += ids.length;
    else if (g.spec.kind === 'tableau') tableauCards += ids.length;
    ids.forEach((c, j) => {
      const p = g.cards[j];
      if (!p) return;
      const next = g.cards[j + 1];
      // hidden under the next card of the same pile (stock, foundations, the waste's buried part)
      if (next && Math.abs(next.x - p.x) < 0.25 && Math.abs(next.y - p.y) < 0.25) return;
      const card: MiniCard = { card: c, face: faceOf(faces, c), x: p.x, y: p.y, up: faceUp[c] === 1, top: j === ids.length - 1 && !covered.has(c) };
      if (next && next.x === p.x && next.y - p.y < BARE_STEP * L.cw) card.bare = true;
      cards.push(card);
    });
  }
  let bottom = 0;
  let tableauTop = height;
  for (const sl of slots) {
    bottom = Math.max(bottom, sl.y + L.ch);
    if (sl.kind === 'tableau') tableauTop = Math.min(tableauTop, sl.y);
  }
  // slotless tableau positions still mark where the tableau starts
  for (const g of L.piles.values()) if (g.spec.noSlot && g.spec.kind === 'tableau') tableauTop = Math.min(tableauTop, g.slot.y);
  for (const c of cards) bottom = Math.max(bottom, c.y + L.ch);
  const contentBottom = Math.min(height, bottom + pad);
  return { width, height, cw: L.cw, ch: L.ch, r: Math.max(1.5, L.cw * 0.08), slots, cards, foundationCards, totalCards, tableauCards, contentBottom, tableauTop };
}

/**
 * The mini board cut to its content (GameShelf.previewCrop: long columns that rarely fill the
 * box): as high as the lowest card, but always the tableau's top plus `minCards` card heights.
 * Only the picture's height changes (the cards keep their size and place).
 */
export function cropMiniBoard(m: MiniBoard, minCards = 2.5): MiniBoard {
  const min = m.tableauTop < m.height ? m.tableauTop + minCards * m.ch + Math.max(2, m.width * 0.02) : m.height;
  const height = Math.round(Math.min(m.height, Math.max(m.contentBottom, min)) * 10) / 10;
  return height < m.height ? { ...m, height } : m;
}

const f = (n: number): string => String(Math.round(n * 10) / 10);

/**
 * SVG markup for a mini board. `labels` = rank labels (B/D/K or J/Q/K). The suit shapes are
 * the app's sprite symbols #s0…#s3 (index.html). `id` prefixes the ids of the shared defs.
 */
export function miniBoardSvg(m: MiniBoard, labels: readonly string[], id = 'mb'): string {
  const { cw, ch, r } = m;
  const inset = cw * 0.07;
  const frame = cw * 0.15;
  // Card back: paper margin, ground, fine lattice, inner frame (a small "Gitter"). It is <use>d,
  // and document CSS does not reach into <use> copies, so the colours are inline var()s.
  const back =
    `<g id="${id}-b">` +
    `<rect style="fill:var(--face);stroke:rgba(var(--shadow-rgb),.3)" stroke-width=".6" width="${f(cw)}" height="${f(ch)}" rx="${f(r)}"/>` +
    `<rect style="fill:var(--back-1)" x="${f(inset)}" y="${f(inset)}" width="${f(cw - 2 * inset)}" height="${f(ch - 2 * inset)}" rx="${f(r * 0.6)}"/>` +
    `<rect fill="url(#${id}-l)" x="${f(frame)}" y="${f(frame)}" width="${f(cw - 2 * frame)}" height="${f(ch - 2 * frame)}"/>` +
    `<rect style="fill:none;stroke:var(--back-2)" stroke-width=".8" x="${f(frame)}" y="${f(frame)}" width="${f(cw - 2 * frame)}" height="${f(ch - 2 * frame)}" rx="${f(r * 0.4)}"/>` +
    `</g>`;
  const cell = Math.max(2, cw * 0.16);
  const lattice =
    `<pattern id="${id}-l" width="${f(cell)}" height="${f(cell * 1.4)}" patternUnits="userSpaceOnUse">` +
    `<path style="stroke:var(--back-2)" stroke-width=".5" stroke-opacity=".45" d="M0 0L${f(cell)} ${f(cell * 1.4)}M${f(cell)} 0L0 ${f(cell * 1.4)}"/></pattern>`;

  let out = '';
  // slot class by pile kind (ms-cell: the darker free-cell well, launcher.css)
  // an empty fixed-suit foundation: its faint suit symbol (46 % of the card width, centred, like
  // `.slot svg.suit-ghost` on the board); colour and opacity from the class (.mini .mg)
  const ghost = cw * 0.46;
  for (const s of m.slots) {
    out += `<rect class="ms ms-${s.kind}" x="${f(s.x)}" y="${f(s.y)}" width="${f(cw)}" height="${f(ch)}" rx="${f(r)}"/>`;
    if (s.suit !== undefined) out += `<use class="mg" href="#s${s.suit}" x="${f(s.x + (cw - ghost) / 2)}" y="${f(s.y + (ch - ghost) / 2)}" width="${f(ghost)}" height="${f(ghost)}"/>`;
  }

  const rk = cw * 0.38;
  const pip = cw * 0.26;
  const big = cw * 0.5;
  for (const c of m.cards) {
    if (!c.up) {
      out += `<use href="#${id}-b" x="${f(c.x)}" y="${f(c.y)}"/>`;
      continue;
    }
    const s = suitOf(c.face);
    const label = labels[rankOf(c.face)] ?? '?';
    out += `<rect class="mc" x="${f(c.x)}" y="${f(c.y)}" width="${f(cw)}" height="${f(ch)}" rx="${f(r)}"/>`;
    if (c.bare) continue;
    out +=
      `<text class="i${s}${label.length > 1 ? ' t' : ''}" x="${f(c.x + cw * 0.07)}" y="${f(c.y + cw * 0.06 + rk * 0.72)}" font-size="${f(rk)}">${label}</text>` +
      `<use class="i${s}" href="#s${s}" x="${f(c.x + cw - pip - cw * 0.07)}" y="${f(c.y + cw * 0.09)}" width="${f(pip)}" height="${f(pip)}"/>`;
    if (c.top) out += `<use class="i${s}" href="#s${s}" x="${f(c.x + (cw - big) / 2)}" y="${f(c.y + ch * 0.58 - big / 2)}" width="${f(big)}" height="${f(big)}"/>`;
  }
  return (
    `<svg class="mini" viewBox="0 0 ${f(m.width)} ${f(m.height)}" aria-hidden="true" focusable="false">` +
    `<defs>${lattice}${back}</defs>${out}</svg>`
  );
}
