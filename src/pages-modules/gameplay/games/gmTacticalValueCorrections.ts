import type { InteractiveSession } from '@/engine/InteractiveSession';
import type {
  IGameSession,
  IGmCorrectionAppliedPayload,
} from '@/types/gameplay';

import { gmCorrectionText } from '@/components/gameplay/EventLogDisplay.conditionText';
import {
  type IPreviewedCommand,
  plannedCorrection,
  setsValue,
} from '@/components/gameplay/TacticalActionDock/gmPlannedCorrection';
import { battleSides } from '@/utils/gameplay/battleSides';
import { boardOfBattle } from '@/utils/gameplay/boardShape';
import { closedToGmCorrections } from '@/utils/gameplay/gmCorrectionRules';

export const NOT_IN_PLAY = 'Only a battle in play can be corrected.';

/** What an approval does, in the words of its row in the battle log. */
export function correctionSummary(
  { units, currentState, config }: IGameSession,
  payloads: readonly IGmCorrectionAppliedPayload[],
): string | undefined {
  const [first] = payloads;
  if (!first) return undefined;
  const name = (id: string): string =>
    units.find((unit) => unit.id === id)?.name ?? 'A unit';
  const sides = battleSides(currentState.units);
  const board = boardOfBattle(config);
  return [
    ...('unitId' in first ? [name(first.unitId)] : []),
    ...payloads.map((payload) => gmCorrectionText(payload, name, sides, board)),
  ].join(' · ');
}

/** What the live battle on this device would record for this value. */
export function plannedSoloCorrection(
  previewed: IPreviewedCommand,
  interactiveSession: InteractiveSession | null,
  networked: boolean,
): ReturnType<typeof plannedCorrection> {
  const refused = (refusal: string) => ({ payloads: [], refusal });
  if (!setsValue(previewed.commandId)) return { payloads: [] };
  if (networked)
    return refused('Corrections work only in a battle played on this device.');
  if (!interactiveSession) return refused(NOT_IN_PLAY);
  // Whoever corrects here also plays here.
  const closed = closedToGmCorrections(interactiveSession.getSession());
  return closed
    ? refused(closed)
    : plannedCorrection(previewed, interactiveSession.getGmCorrectionRefusal);
}
