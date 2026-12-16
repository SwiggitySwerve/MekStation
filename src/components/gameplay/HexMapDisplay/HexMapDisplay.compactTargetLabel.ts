import type { ICombatRangeHex, IUnitToken } from '@/types/gameplay';

import { isTokenVisibleToViewer } from '@/components/gameplay/fogVisibility';
import {
  discloseCombatTargets,
  formatUnknownContactCount,
} from '@/utils/gameplay/combatTargetDisclosure';

import { deriveLabelNames } from '../tabletop/labelNames';
import { labelledTokens } from '../tabletop/TabletopLabels';
import { capitalizeHoverLabel } from './HexMapDisplay.terrainTooltip';

function countPhrase(count: number, noun: string): string {
  return count === 1 ? noun : `${count} ${noun}s`;
}

/**
 * Compact target reading: the tabletop tag name of each target the viewer
 * may read (`combatTargetDisclosure`) and can see (`labelledTokens` +
 * `deriveLabelNames`, the overhead tags' owner), and only a count for
 * withheld contacts or units with no named token. Raw unit ids never reach
 * the player.
 */
export function formatCompactCombatTargetLabel(
  combatInfo: ICombatRangeHex,
  tokens: readonly IUnitToken[] = [],
): string {
  if (combatInfo.targetUnitIds.length === 0) return 'No target';
  const names = deriveLabelNames(labelledTokens(tokens));
  const { disclosedUnitIds, unknownContactCount } =
    discloseCombatTargets(combatInfo);
  const named: string[] = [];
  let unnamed = 0;
  let unknown = unknownContactCount;
  for (const unitId of disclosedUnitIds) {
    const token = tokens.find((candidate) => candidate.unitId === unitId);
    const name = names.get(unitId)?.full;
    if (token && !isTokenVisibleToViewer(token)) {
      unknown += 1;
    } else if (name) {
      named.push(name);
    } else {
      unnamed += 1;
    }
  }
  const parts = [
    named.join(', '),
    unnamed > 0 ? countPhrase(unnamed, 'enemy unit') : '',
    formatUnknownContactCount(unknown),
  ].filter(Boolean);
  return capitalizeHoverLabel(parts.join(' + '));
}
