/**
 * GM / referee command family for tactical intervention previews.
 *
 * GM commands are filtered out of the registry for non-GM shellModes as an
 * ergonomic visibility rule. Every command commits a GM intervention preview
 * intent; the intervention service still owns authority, redaction, and
 * approval.
 */

import type { AppIconName } from '@/components/ui/AppIcon';
import type { CommandAvailability, ITacticalCommand } from '@/types/gameplay';

import {
  buildGmTacticalCommandIntent,
  GM_TACTICAL_COMMAND_IDS,
  GM_TACTICAL_PREVIEW_ACTION_ID,
  type GmTacticalCommandId,
} from '@/lib/interventions';

import { ALL_GAME_PHASES, alwaysAvailable } from './commandDescriptorHelpers';

/** What differs between the commands; `needsUnit` ones correct one unit. */
export const GM_COMMAND_DISPLAY: Readonly<
  Record<
    GmTacticalCommandId,
    {
      readonly label: string;
      readonly title: string;
      readonly icon: AppIconName;
      readonly needsUnit?: true;
      readonly scope: 'unit' | 'battle';
    }
  >
> = {
  'gm.advance-phase': {
    label: 'Advance Phase (GM)',
    title: 'Advance',
    icon: 'end-turn',
    scope: 'battle',
  },
  'gm.set-position-facing': {
    label: 'Set Position/Facing (GM)',
    title: 'Position',
    icon: 'location',
    scope: 'unit',
    needsUnit: true,
  },
  'gm.set-damage': {
    label: 'Set Damage (GM)',
    title: 'Damage',
    icon: 'impact',
    scope: 'unit',
    needsUnit: true,
  },
  'gm.set-heat-ammo': {
    label: 'Set Heat and Ammo (GM)',
    title: 'Heat & Ammo',
    icon: 'ammo',
    scope: 'unit',
    needsUnit: true,
  },
  'gm.set-initiative': {
    label: 'Set Initiative (GM)',
    title: 'Initiative',
    icon: 'roll',
    scope: 'battle',
  },
  'gm.set-lifecycle': {
    label: 'Mark Rescued (GM)',
    title: 'Rescue',
    icon: 'repair',
    scope: 'unit',
    needsUnit: true,
  },
  'gm.correct-attack': {
    label: 'Correct Attack (GM)',
    title: 'Attack',
    icon: 'aim',
    scope: 'battle',
  },
  'gm.restore-equipment': {
    label: 'Take Back Critical Hit (GM)',
    title: 'Undo Critical',
    icon: 'undo-critical',
    scope: 'battle',
  },
  'gm.set-objective': {
    label: 'Set Objective (GM)',
    title: 'Objective',
    icon: 'objective',
    scope: 'battle',
  },
};

const GM_COMMANDS: readonly ITacticalCommand[] = GM_TACTICAL_COMMAND_IDS.map(
  (id) => ({
    id,
    category: 'gm',
    label: GM_COMMAND_DISPLAY[id].label,
    phaseConstraints: ALL_GAME_PHASES,
    requiresConfirmation: true,
    undoable: id !== 'gm.advance-phase',
    availability: GM_COMMAND_DISPLAY[id].needsUnit
      ? selectedOrActiveUnitAvailability
      : alwaysAvailable,
    commit: commitGmPreviewIntent(id),
  }),
);

export function buildGmReferralCommands(): readonly ITacticalCommand[] {
  return [...GM_COMMANDS];
}

function selectedOrActiveUnitAvailability(
  ctx: Parameters<ITacticalCommand['availability']>[0],
): CommandAvailability {
  if (!ctx.selectedUnitId && !ctx.activeUnitId) {
    return { available: false, reason: 'Select a unit for its orders' };
  }
  return { available: true };
}

function commitGmPreviewIntent(commandId: GmTacticalCommandId) {
  return (ctx: Parameters<ITacticalCommand['commit']>[0]) => ({
    actionId: GM_TACTICAL_PREVIEW_ACTION_ID,
    payload: buildGmTacticalCommandIntent(commandId, ctx),
  });
}
