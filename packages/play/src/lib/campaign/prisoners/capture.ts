/**
 * Who is taken prisoner after a contract battle the player won.
 * MekHQ CapturePrisoners.java (e7adc2c).
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IContract } from '@/types/campaign/Mission';
import type { IFallenCaptive, IPrisoner } from '@/types/campaign/Prisoner';
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import type { IGameCreatedPayload } from '@/types/gameplay';

import { readDeltaExitReason } from '@/lib/battle-session/outcome/deltaExitReason';
import { CampaignType } from '@/types/campaign/CampaignType';
import { isContractInert } from '@/types/campaign/ContractLifecycleRules';
import { isContract } from '@/types/campaign/Mission';
import {
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameEventType, GameSide } from '@/types/gameplay';

import { isClanFaction } from '../../starmap/factionNames';
import { generateRandomName } from '../markets/personnelMarket';
import { roll2d6 } from '../utils/campaignDice';
import { createKeyedRandom, type RandomFn } from '../utils/campaignRng';
import {
  bondsmanDate,
  capturingForce,
  defectionChance,
  rollFate,
} from './fate';

/**
 * 8, -1 for holding the field, +4 for a pilot going to ground, -1 for VTOLs
 * (CapturePrisoners.java:97-102,124,150-151). Our rule: no sensor bonus.
 */
const CAPTURE_TARGET = 10;
/** Two tries at an ejected pilot (CapturePrisoners.java:81). */
const CAPTURE_ATTEMPTS = 2;

/** Whether a search finds someone who went to ground. */
export function isFound(random: RandomFn): boolean {
  return Array.from(
    { length: CAPTURE_ATTEMPTS },
    () => roll2d6(random) >= CAPTURE_TARGET,
  ).includes(true);
}

/**
 * How a unit's living pilot was left behind: ejected, or aboard a destroyed or
 * crippled, abandoned unit, or a squad the other side carried off. False for
 * the dead, those who left the map and those whose unit still stands.
 */
export function leftOnField(
  outcome: ICombatOutcome,
  delta: IUnitCombatDelta,
): 'ejected' | 'aboard' | false {
  if (
    delta.neverArrived ||
    delta.pilotState.killed ||
    delta.pilotState.finalStatus === PilotFinalStatus.KIA
  )
    return false;
  const exit = readDeltaExitReason(outcome, delta);
  if (exit === 'retreated') return false;
  if (exit === 'captured') return 'aboard';
  if (exit === 'ejected' || delta.finalStatus === UnitFinalStatus.Ejected)
    return 'ejected';
  return (
    (delta.destroyed ||
      delta.finalStatus === UnitFinalStatus.Destroyed ||
      delta.finalStatus === UnitFinalStatus.Crippled) &&
    'aboard'
  );
}

/** The running contract whose battle may take prisoners, for either side. */
export function captureContract(
  campaign: ICampaign,
  outcome: ICombatOutcome,
): IContract | undefined {
  const contract = outcome.contractId
    ? campaign.missions.get(outcome.contractId)
    : undefined;
  return campaign.options.usePrisonerEvents !== false &&
    isContract(contract) &&
    !isContractInert(contract)
    ? contract
    : undefined;
}

/**
 * Whether this enemy unit's pilot ends up in our hands: picked up from a
 * wreck, or found after ejecting.
 */
function isCaptured(
  outcome: ICombatOutcome,
  delta: IUnitCombatDelta,
  random: RandomFn,
): boolean {
  const left = leftOnField(outcome, delta);
  return left === 'aboard' || (left === 'ejected' && isFound(random));
}

/**
 * The campaign fields after this battle's captures, or nothing to change: the
 * new prisoners and bondsmen, and those who took their own life. Needs a
 * contract, a win and prisoner events on. Rolls come from the campaign seed,
 * the match and the unit, so applying a match again takes the same people;
 * the dice for a warrior's fate have a stream of their own.
 */
export function capturePrisoners(
  campaign: ICampaign,
  outcome: ICombatOutcome,
  playerWon: boolean,
): Partial<Pick<ICampaign, 'prisoners' | 'prisonerCustody'>> {
  const contract = captureContract(campaign, outcome);
  if (!playerWon || !contract) return {};
  const created = outcome.report.log.find(
    (event) => event.type === GameEventType.GameCreated,
  )?.payload as IGameCreatedPayload | undefined;
  const faction = contract.targetId;
  const captor = capturingForce(campaign);
  const held = campaign.prisoners ?? [];
  const before = campaign.prisonerCustody?.fallen ?? [];
  const fallen: IFallenCaptive[] = [];
  const taken = outcome.unitDeltas.flatMap((delta): IPrisoner[] => {
    const id = `prisoner-${outcome.matchId}-${delta.unitId}`;
    const random = createKeyedRandom(campaign, id);
    if (
      delta.side !== GameSide.Opponent ||
      [...held, ...before].some((one) => one.id === id) ||
      !isCaptured(outcome, delta, random)
    )
      return [];
    const unit = created?.units.find((one) => one.id === delta.unitId);
    // A battle records no enemy pilot names.
    const name = generateRandomName(random);
    const fateRandom = createKeyedRandom(campaign, `${id}:fate`);
    const fate = rollFate(
      faction,
      captor,
      campaign.currentDate.getUTCFullYear(),
      fateRandom,
    );
    if (fate === 'seppuku' || fate === 'bondsref') {
      fallen.push({ id, name, faction, how: fate });
      return [];
    }
    // A Clan offers its prisoners no way over, and a Clan warrior who would
    // change sides becomes a bondsman (CapturePrisoners.java:249-260).
    const wouldJoin =
      captor !== CampaignType.CLAN &&
      Math.floor(random() * defectionChance(faction, captor)) === 0;
    const bondsman =
      fate === 'bondsman' || (wouldJoin && isClanFaction(faction));
    return [
      {
        id,
        name,
        faction,
        ...(unit && { gunnery: unit.gunnery, piloting: unit.piloting }),
        capturedOn: campaign.currentDate.toISOString().slice(0, 10),
        matchId: outcome.matchId,
        contractId: contract.id,
        willingToDefect: wouldJoin && !bondsman,
        ...(delta.pilotState.wounds > 0 && {
          wounds: delta.pilotState.wounds,
        }),
        ...(bondsman && {
          bondsmanFrom: bondsmanDate(campaign.currentDate, fateRandom),
        }),
      },
    ];
  });
  return {
    ...(taken.length && { prisoners: [...held, ...taken] }),
    ...(fallen.length && {
      prisonerCustody: {
        ...campaign.prisonerCustody,
        fallen: [...before, ...fallen],
      },
    }),
  };
}
