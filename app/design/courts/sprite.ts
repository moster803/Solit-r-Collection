/**
 * Builds the court sprite (the three half-figure symbols + the clip paths of the court markup).
 * vite.config.ts writes it into index.html at the COURT_SPRITE_MARK comment, in dev and build,
 * so the shipped symbols are always exactly what figures.ts says (tests/unit/card-art.test.ts).
 */
import { courtClipDefs } from '../../src/render/card-art';
import { J, K, Q } from './figures';

export const COURT_SPRITE_MARK = '<!-- court-sprite -->';

/** Symbols fk, fq, fj and <defs> with clipPath#cc1 / #ccn, without line breaks or indentation. */
export function courtSprite(): string {
  const tight = (s: string): string => s.replace(/\n\s*/g, '').trim();
  return [K, Q, J].map(tight).join('') + `<defs>${courtClipDefs()}</defs>`;
}

/** index.html with the sprite in place of the mark (throws if the mark is missing). */
export function withCourtSprite(html: string): string {
  if (!html.includes(COURT_SPRITE_MARK)) throw new Error(`index.html: ${COURT_SPRITE_MARK} is missing`);
  return html.replace(COURT_SPRITE_MARK, courtSprite());
}
