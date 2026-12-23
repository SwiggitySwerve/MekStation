/**
 * Who is taken prisoner after a contract battle the player won.
 * MekHQ CapturePrisoners.java (e7adc2c).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPrisoner } from '@/types/campaign/Prisoner';
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import type { IGameCreatedPayload } from '@/types/gameplay';

import { readDeltaExitReason } from '@/lib/battle-session/outcome/deltaExitReason';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { isContract } from '@/types/campaign/Mission';
import {
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameEventType, GameSide } from '@/types/gameplay';

import { generateRandomName } from '../markets/personnelMarket';
import { createKeyedRandom, type RandomFn } from '../utils/campaignRng';

/**
 * 8, -1 for holding the field, +4 for a pilot going to ground, -1 for VTOLs
 * (CapturePrisoners.java:97-102,124,150-151). Our rule: no sensor bonus.
 */
const CAPTURE_TARGET = 10;
/** Two tries at an ejected pilot (CapturePrisoners.java:81). */
const CAPTURE_ATTEMPTS = 2;
/** 1 in 100, 1 in 80 from mercenaries (CapturePrisoners.java:83-84,365-389). */
const DEFECTION_CHANCE = 100;
const MERCENARY_DEFECTION_CHANCE = 80;

const die = (random: RandomFn): number => Math.floor(random() * 6) + 1;

/**
 * Whether this enemy unit's pilot ends up in our hands. A pilot still in a
 * destroyed or crippled, abandoned unit is picked up; an ejected one has to be
 * found. The dead and those who left the map are gone.
 */
function isCaptured(
  outcome: ICombatOutcome,
  delta: IUnitCombatDelta,
  random: RandomFn,
): boolean {
  if (
    delta.pilotState.killed ||
    delta.pilotState.finalStatus === PilotFinalStatus.KIA
  )
    return false;
  const exit = readDeltaExitReason(outcome, delta);
  if (exit === 'retreated') return false;
  if (exit === 'ejected' || delta.finalStatus === UnitFinalStatus.Ejected) {
    return Array.from(
      { length: CAPTURE_ATTEMPTS },
      () => die(random) + die(random) >= CAPTURE_TARGET,
    ).includes(true);
  }
  return (
    delta.destroyed ||
    delta.finalStatus === UnitFinalStatus.Destroyed ||
    delta.finalStatus === UnitFinalStatus.Crippled
  );
}

/**
 * The campaign's prisoners after this battle, or nothing to change. Needs a
 * contract, a win and prisoner events on. Rolls come from the campaign seed,
 * the match and the unit, so applying a match again takes the same people.
 */
export function capturePrisoners(
  campaign: ICampaign,
  outcome: ICombatOutcome,
  playerWon: boolean,
): { readonly prisoners?: readonly IPrisoner[] } {
  const contract = outcome.contractId
    ? campaign.missions.get(outcome.contractId)
    : undefined;
  if (
    !playerWon ||
    campaign.options.usePrisonerEvents === false ||
    !contract ||
    !isContract(contract) ||
    isContractInert(contract)
  )
    return {};
  const created = outcome.report.log.find(
    (event) => event.type === GameEventType.GameCreated,
  )?.payload as IGameCreatedPayload | undefined;
  const chance = /^merc/i.test(contract.targetId)
    ? MERCENARY_DEFECTION_CHANCE
    : DEFECTION_CHANCE;
  const held = campaign.prisoners ?? [];
  const taken = outcome.unitDeltas.flatMap((delta): IPrisoner[] => {
    const id = `prisoner-${outcome.matchId}-${delta.unitId}`;
    const random = createKeyedRandom(campaign, id);
    if (
      delta.side !== GameSide.Opponent ||
      held.some((one) => one.id === id) ||
      !isCaptured(outcome, delta, random)
    )
      return [];
    const unit = created?.units.find((one) => one.id === delta.unitId);
    return [
      {
        id,
        // A battle records no enemy pilot names.
        name: generateRandomName(random),
        faction: contract.targetId,
        ...(unit && { gunnery: unit.gunnery, piloting: unit.piloting }),
        capturedOn: campaign.currentDate.toISOString().slice(0, 10),
        matchId: outcome.matchId,
        contractId: contract.id,
        willingToDefect: Math.floor(random() * chance) === 0,
      },
    ];
  });
  return taken.length ? { prisoners: [...held, ...taken] } : {};
}
