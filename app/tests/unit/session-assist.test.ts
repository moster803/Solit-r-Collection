/** SessionFlags.assisted (docs/analyse/yukon-erfolge.md §14.4): undo sets it, saves keep it, old saves count as assisted once started. */
import { describe, expect, it } from 'vitest';
import { GameSession } from '../../src/engine/session';
import { klondike } from '../../src/games/klondike';
import { decodeSession, encodeSession } from '../../src/persist/savegame';

const o = klondike.defaultOptions;
function played(n = 3): GameSession<typeof o> {
  const s = GameSession.deal(klondike, 4711, o);
  for (let i = 0; i < n; i++) {
    const m = s.hint() ?? s.legalMoves()[0];
    if (m) s.play(m, 'off');
  }
  return s;
}

describe('assisted flag', () => {
  it('false on a new deal and after plain moves', () => {
    expect(GameSession.deal(klondike, 1, o).flags).toEqual({ restarted: false, counted: false, assisted: false });
    expect(played().flags.assisted).toBe(false);
    expect(GameSession.deal(klondike, 1, o, { restarted: true }).flags).toEqual({ restarted: true, counted: false, assisted: false });
  });

  it('undo and undoMany set it; an undo with nothing to take back does not', () => {
    const fresh = GameSession.deal(klondike, 1, o);
    expect(fresh.undo()).toBeNull();
    expect(fresh.flags.assisted).toBe(false);
    const a = played();
    a.undo();
    expect(a.flags.assisted).toBe(true);
    const b = played();
    expect(b.undoMany(2)).toHaveLength(2);
    expect(b.flags.assisted).toBe(true);
  });

  it('save round trip keeps it either way', () => {
    for (const assisted of [false, true]) {
      const s = played();
      s.flags.assisted = assisted;
      const saved = encodeSession(s);
      expect(saved.flags.assisted).toBe(assisted);
      expect(decodeSession(klondike, JSON.parse(JSON.stringify(saved)))?.session.flags.assisted).toBe(assisted);
    }
  });

  it('an older save without the field: assisted iff counted', () => {
    const s = played();
    const raw = JSON.parse(JSON.stringify(encodeSession(s))) as { flags: Record<string, unknown> };
    delete raw.flags.assisted;
    expect(decodeSession(klondike, raw)?.session.flags.assisted).toBe(true);
    raw.flags.counted = false;
    expect(decodeSession(klondike, raw)?.session.flags.assisted).toBe(false);
    // no counted field: it follows the board (started)
    delete raw.flags.counted;
    expect(decodeSession(klondike, raw)?.session.flags.assisted).toBe(true);
    const unstarted = JSON.parse(JSON.stringify(encodeSession(GameSession.deal(klondike, 9, o)))) as { flags: Record<string, unknown> };
    delete unstarted.flags.assisted;
    expect(decodeSession(klondike, unstarted)?.session.flags.assisted).toBe(false);
    // a damaged value reads like a missing one: never "no help" for a started game
    raw.flags.assisted = 'yes';
    expect(decodeSession(klondike, raw)?.session.flags.assisted).toBe(true);
    raw.flags.counted = false;
    expect(decodeSession(klondike, raw)?.session.flags.assisted).toBe(false);
  });
});
