/**
 * Texts for refused moves (`GameModule.whyNot`): one German toast per `MoveRefusal` code.
 * Pure, so the mapping is unit-tested (tests/unit/shared-spider-hooks.test.ts).
 */

import type { MoveRefusal } from '../../games/types';
import { t } from '../i18n';

export function refusalText(why: MoveRefusal): string {
  switch (why.code) {
    case 'capacity':
      return t.toast.tooMany(why.max, why.toEmpty);
    case 'mixedRun':
      return t.toast.mixedRun;
    case 'notRun':
      return t.toast.notRun;
    case 'dealBlocked':
      return t.toast.dealBlocked;
    case 'covered':
      return t.toast.covered;
    case 'kingStop':
      return t.toast.kingStop;
    case 'noPair':
      return t.toast.noPair;
    case 'stockEmpty':
      return t.toast.stockEmpty;
    case 'kingOnly':
      return t.toast.kingOnly;
    case 'sameSuit':
      return t.toast.sameSuit;
    case 'notFree':
      return t.toast.notFree;
  }
}
