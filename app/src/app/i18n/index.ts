/**
 * Locale selection. Only German exists today; an English file would be added as
 * `en.ts` (same `Strings` shape) and picked here from settings / navigator.language.
 */
import { de, type Strings } from './de';

export type { Strings };

export const t: Strings = de;
