/**
 * Display projections for the solo battle review. Every value is read from
 * a recorded state or report; nothing here decides a game rule.
 */
import type { IGameState, IGameUnit, IUnitGameState } from '@/types/gameplay';
import type { IPostBattleReport } from '@/utils/gameplay/postBattleReport';

import { HEX6_LABELS } from '@/lib/battle-session/facingRules';
import { GameSide } from '@/types/gameplay';
import { sumLocationValues } from '@/types/gameplay/CombatLocationHelpers';
import { tracksHeat } from '@/utils/gameplay/damage/plasmaCannon';

import {
  pilotOrCrewState,
  type PilotOrCrewState,
} from '../recordSheetLiveFacts';
import { remainingStructure, soloUnitPresentation } from '../soloUnitDisplay';
import { UNIT_STATUS_LABEL, unitStatusKind } from './unitStatusWording';

export {
  battleResultForSide as outcomeFor,
  BATTLE_RESULT_LABEL as OUTCOME_LABEL,
} from '@/types/gameplay/BattleResult';

export function winnerLabel(winner: IPostBattleReport['winner']): string {
  if (winner === 'draw') return 'No winner';
  return sideLabel(winner);
}

export function sideLabel(side: GameSide): string {
  return side === GameSide.Player ? 'Your force' : 'Opposing force';
}

/** The shared status ladder; a unit with no recorded state says so. */
export function unitStatusLabel(state: IUnitGameState | undefined): string {
  return state ? UNIT_STATUS_LABEL[unitStatusKind(state)] : 'Not recorded';
}

export interface IReviewUnitRow {
  readonly unitId: string;
  readonly name: string;
  readonly side: GameSide;
  readonly hex: string;
  readonly facing: string;
  /** Null for a unit without a heat scale. */
  readonly heat: number | null;
  readonly armor: number;
  readonly structure: number;
  readonly pilotOrCrew: PilotOrCrewState | undefined;
  readonly status: string;
}

type ReviewRosterUnit = Pick<
  IGameUnit,
  'id' | 'name' | 'unitRef' | 'structureByLocation'
> &
  Partial<Pick<IGameUnit, 'tonnage' | 'customUnitDefinition'>>;

/** Rows in roster order, read straight from one folded state. Units the
 * state does not hold yet are left out rather than guessed. */
export function reviewUnitRows(
  state: IGameState,
  roster: readonly ReviewRosterUnit[],
): readonly IReviewUnitRow[] {
  return roster.flatMap((opening) => {
    const unit = state.units[opening.id];
    return unit ? [rowFor(unit, opening)] : [];
  });
}

function rowFor(
  unit: IUnitGameState,
  opening: ReviewRosterUnit,
): IReviewUnitRow {
  return {
    unitId: unit.id,
    name: soloUnitPresentation(opening).name,
    side: unit.side,
    hex: `${unit.position.q}, ${unit.position.r}`,
    facing: HEX6_LABELS[unit.facing] ?? String(unit.facing),
    heat: tracksHeat(unit) ? unit.heat : null,
    armor: sumLocationValues(unit.armor),
    structure: remainingStructure(unit, opening),
    pilotOrCrew: pilotOrCrewState(unit),
    status: unitStatusLabel(unit),
  };
}
