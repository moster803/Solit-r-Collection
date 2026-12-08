/** The 'achievement' sound and vibration (a new Erfolg in the win / over sheet). */
import { describe, expect, it } from 'vitest';
import { ACHIEVEMENT_NOTES, VIBRATION, scalePattern, soundFor, vibrationFor } from '../../src/fx/spec';
import { LEVEL } from '../../src/fx/synth';

describe("fx 'achievement'", () => {
  it('a soft chime and a light double buzz, only for the player', () => {
    expect(soundFor('achievement')).toEqual({ recipe: 'achievement', gain: 1 });
    expect(soundFor('achievement', 'auto')).toBeNull();
    expect(soundFor('achievement', 'undo')).toBeNull();
    expect(soundFor('achievement', 'deal')).toBeNull();
    expect(VIBRATION.achievement).toEqual([12, 50, 18]);
    expect(vibrationFor('achievement')).toEqual([12, 50, 18]);
    expect(vibrationFor('achievement', 'player', 'light')).toEqual(scalePattern([12, 50, 18], 'light'));
    expect(vibrationFor('achievement', 'player', 'strong')).toEqual([18, 50, 27]);
    expect(vibrationFor('achievement', 'auto')).toBeNull();
    expect(vibrationFor('achievement', 'player', 'off')).toBeNull();
    // a fourth apart, at about a foundation note, well below the win
    expect((ACHIEVEMENT_NOTES[1] as number) - (ACHIEVEMENT_NOTES[0] as number)).toBe(5);
    expect(LEVEL.achievement).toBeLessThanOrEqual(LEVEL.foundation);
    expect(LEVEL.achievement).toBeGreaterThan(LEVEL.foundation * 0.6);
  });
});
