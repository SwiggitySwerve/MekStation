import type { IBoardSize } from '@/utils/gameplay/boardShape';

import {
  logEndReason,
  roundLabel,
} from '@/components/gameplay/battleLog/roundLabel';
import {
  criticalOutcome,
  formatCriticalEntry,
  formatDamageEntry,
  formatPilotHitEntry,
  formatUnitDestroyedEntry,
  humanLocation,
} from '@/components/gameplay/damageFeedback';
import { formatCondition } from '@/components/gameplay/EventLogDisplay.conditionText';
import { formatRuntimeMovementStateChangedEvent } from '@/components/gameplay/EventLogDisplay.runtimeMovement';
import { recordSheetWeaponLocationLabels } from '@/components/gameplay/recordSheetLiveFacts';
import { shotWeaponName } from '@/lib/battle-session/battleWeaponNames';
import {
  GameEventType,
  GameSide,
  MORALE_LEVELS,
  MovementType,
  type IGameEndedPayload,
  type IMoraleShiftedPayload,
  type ICriticalHitResolvedPayload,
  type IComponentDestroyedPayload,
  type IDamageAppliedPayload,
  type IAttackLockedPayload,
  type IFallOnUnit,
  type IFormattedEvent,
  type IHeatPayload,
  type IHitGroup,
  type IGameEvent,
  type IInitiativeOrderSetPayload,
  type IInitiativeRolledPayload,
  type IMovementDeclaredPayload,
  type IMovementInterruptedPayload,
  type IPhaseChangedPayload,
  type IAttackDeclaredPayload,
  type IPhysicalAttackDeclaredPayload,
  type IPhysicalAttackResolvedPayload,
  type IPilotHitPayload,
  type IPSRTriggeredPayload,
  type IPSRResolvedPayload,
  type IUnitFellPayload,
  type IUnitDestroyedPayload,
  type IIndirectFireForwardObserverPayload,
  type IIndirectFireSpotterLostPayload,
  type IIndirectFireSpotterSelectedPayload,
  type IViewedSpotterPayload,
  UNSEEN_SPOTTER_NAME,
} from '@/types/gameplay';
import { plural } from '@/utils/formatting/plural';
import { shotsOfMode } from '@/utils/gameplay/autocannonModes';
import { isPopUpMineLauncher } from '@/utils/gameplay/battlearmor/popUpMines';
import { ALL_GAME_SIDES } from '@/utils/gameplay/battleSides';
import { mountJams } from '@/utils/gameplay/directionalTorsoMounts';
import {
  IMPROVISED_CLUB_NAMES,
  physicalAttackTypeLabel,
} from '@/utils/gameplay/physicalAttacks/types';

import {
  fallText,
  pilotingResultText,
  pilotingTriggerText,
} from './pilotingReadout';
import { rollComparison } from './rollReadout';
import { freeForAllName } from './sideLook';
import { freeForAllInitiativeLine } from './turnSequence/initiativeLine';
import { formatAttackHitDetail } from './turnSequence/shotSummary';
import {
  battleOutcomeLabel,
  initiativeRerolls,
  initiativeScores,
  moraleLabel,
  phaseEntryStage,
  turnSideLabel,
} from './turnSequence/turnPresentation';

interface IEventFormatContext {
  readonly weaponLookup: Record<string, string>;
  /** Resolve a unit id to its display name (falls back to the raw id). */
  readonly unitName: (unitId: string) => string;
  /** The battle's sides; empty when the caller reads one event alone. */
  readonly sides: readonly GameSide[];
  /** The recorded opening establishes that neither side is under fog. */
  readonly openBattle?: boolean;
  /** Free-for-all acting order, for the initiative line. */
  readonly order?: readonly GameSide[];
  /** The board of the battle, which says what its edges are called. */
  readonly board?: IBoardSize;
}

interface IEventFormatParts {
  readonly icon?: IFormattedEvent['icon'];
  readonly text: string;
  readonly unitId?: string;
  readonly side?: GameSide;
}

/** What an event says about the Edge point spent on it. */
function edgeNote({ type, payload }: IGameEvent): string {
  const spent = payload as Partial<IDamageAppliedPayload> &
    Partial<IPilotHitPayload> &
    Partial<IUnitFellPayload>;
  const left = spent.edgePointsRemaining;
  // A piloting line already names its Edge reroll and the roll it replaced.
  if (type === GameEventType.PSRResolved)
    return left === undefined || spent.edgeSuperseded
      ? ''
      : ` · ${left} Edge left`;
  const locations = [spent, ...(spent.edgeRerolls ?? [])].flatMap((reroll) =>
    reroll.edgeSupersededLocation ? [reroll.edgeSupersededLocation] : [],
  );
  const note = locations.length
    ? locations
        .map((at) => `Edge: a ${humanLocation(at)} hit was rolled again`)
        .join(' · ')
    : spent.edgeReroll || left !== undefined
      ? 'Edge reroll'
      : '';
  if (!note) return '';
  return ` · ${note}${left === undefined ? '' : `, ${left} Edge left`}`;
}

type EventFormatter = (
  event: IGameEvent,
  context: IEventFormatContext,
) => IEventFormatParts;

const EVENT_ICON_BY_TYPE: Partial<
  Record<GameEventType, IFormattedEvent['icon']>
> = {
  [GameEventType.MovementDeclared]: 'movement',
  [GameEventType.MovementInvalid]: 'movement',
  [GameEventType.MovementLocked]: 'movement',
  [GameEventType.MovementInterrupted]: 'movement',
  [GameEventType.FacingChanged]: 'movement',
  [GameEventType.RuntimeMovementStateChanged]: 'movement',
  [GameEventType.AttackDeclared]: 'attack',
  [GameEventType.AttackLocked]: 'attack',
  [GameEventType.AttacksRevealed]: 'attack',
  [GameEventType.AttackResolved]: 'attack',
  [GameEventType.HexAttackDeclared]: 'attack',
  [GameEventType.HexAttackResolved]: 'attack',
  [GameEventType.ArtilleryFired]: 'attack',
  [GameEventType.PhysicalAttackDeclared]: 'attack',
  [GameEventType.PhysicalAttackResolved]: 'attack',
  [GameEventType.DamageApplied]: 'damage',
  [GameEventType.HeatGenerated]: 'heat',
  [GameEventType.HeatDissipated]: 'heat',
  [GameEventType.HeatEffectApplied]: 'heat',
  [GameEventType.CriticalHit]: 'critical',
  [GameEventType.CriticalHitResolved]: 'critical',
  [GameEventType.ComponentDestroyed]: 'critical',
  [GameEventType.UnitDestroyed]: 'destroyed',
  [GameEventType.AmmoExplosion]: 'critical',
  [GameEventType.PhaseChanged]: 'phase',
  [GameEventType.TurnStarted]: 'phase',
  [GameEventType.TurnEnded]: 'phase',
};

const ICON_COLOR_BY_ICON: Record<IFormattedEvent['icon'], string> = {
  movement: 'text-green-600',
  // The swords are silver by themselves; a miss only fades them.
  attack: '',
  miss: 'opacity-50',
  destroyed: 'text-tactical-danger',
  damage: 'text-orange-600',
  heat: 'text-yellow-600',
  critical: 'text-purple-600',
  phase: 'text-blue-600',
  status: 'text-text-theme-muted',
};

export function getEventIcon(type: GameEventType): IFormattedEvent['icon'] {
  return EVENT_ICON_BY_TYPE[type] ?? 'status';
}

export function getIconColor(icon: IFormattedEvent['icon']): string {
  return ICON_COLOR_BY_ICON[icon];
}

function formatTurnStarted(event: IGameEvent): IEventFormatParts {
  return { text: `${roundLabel(event.turn)} started` };
}

function formatPhaseChanged(
  event: IGameEvent,
  { unitName }: IEventFormatContext,
): IEventFormatParts {
  const entry = event.payload as IPhaseChangedPayload;
  const swept = entry.sweptINarcPods
    ?.map((id) => `${unitName(id)} picked off its iNarc pods. `)
    .join('');
  return { text: `${swept ?? ''}${phaseEntryStage(entry)} begins` };
}

function formatInitiativeOrder(
  event: IGameEvent,
  { sides }: IEventFormatContext,
): IEventFormatParts {
  const { firstMover } = event.payload as IInitiativeOrderSetPayload;
  return { text: `${turnSideLabel(firstMover, sides)} goes first` };
}

function formatInitiativeRolled(
  event: IGameEvent,
  { sides, order, openBattle }: IEventFormatContext,
): IEventFormatParts {
  const payload = event.payload as IInitiativeRolledPayload;
  if (payload.sideRolls)
    return {
      text: `Initiative · ${freeForAllInitiativeLine(payload, order)}. ${freeForAllName(payload.winner)} wins.`,
    };
  const { player, opponent, tied } = initiativeScores(payload, openBattle);
  const winner = turnSideLabel(payload.winner, sides);
  const rerolls = initiativeRerolls(payload);
  return {
    text: `Initiative: Player ${player} vs Opponent ${opponent}. ${winner} wins${tied ? ' the tie' : ''}.${rerolls ? ` ${rerolls}.` : ''}`,
  };
}

/** What each kind of move reads as. */
const MOVED: Partial<Record<string, string>> = {
  [MovementType.Stationary]: 'Stood still',
  [MovementType.Walk]: 'Walked',
  [MovementType.Run]: 'Ran',
  [MovementType.Sprint]: 'Sprinted',
  [MovementType.Evade]: 'Evaded',
  [MovementType.Jump]: 'Jumped',
};

/** How a declared move went, such as "Walked partly backwards". */
export function movedText({
  movementType,
  backward,
  backwardHexes,
  flight,
  takeOff,
  landing,
}: Pick<
  IMovementDeclaredPayload,
  | 'movementType'
  | 'backward'
  | 'backwardHexes'
  | 'flight'
  | 'takeOff'
  | 'landing'
>): string {
  if (takeOff) return takeOff.failed ? 'Failed to take off' : 'Took off';
  if (landing) return 'Landed';
  if (flight) return flight.exit ? 'Flew off the map' : 'Flew';
  const way = backward
    ? ' backwards'
    : backwardHexes
      ? ' partly backwards'
      : '';
  return `${MOVED[movementType] ?? 'Moved'}${way}`;
}

/** What a move used up: MP, or for a flight its speed, height and thrust. */
export function moveCostText({
  flight,
  mpUsed,
}: Pick<IMovementDeclaredPayload, 'flight' | 'mpUsed'>): string {
  return flight
    ? `velocity ${flight.velocity}, altitude ${flight.altitude}, thrust ${mpUsed}`
    : `${mpUsed} MP`;
}

function formatMovementDeclared(event: IGameEvent): IEventFormatParts {
  const payload = event.payload as IMovementDeclaredPayload;
  return {
    unitId: payload.unitId,
    // Hidden information can cut what the move used up.
    text:
      payload.mpUsed === undefined
        ? movedText(payload)
        : `${movedText(payload)} (${moveCostText(payload)})`,
  };
}

/** Why a declared move ended early, and after how many hexes. */
export const STOPPED: Record<IMovementInterruptedPayload['cause'], string> = {
  fall: 'Fell while moving',
  skid: 'Skidded',
  sideslip: 'Sideslipped',
  'bog-down': 'Bogged down while moving',
  backing: 'Could not back over the level',
  destroyed: 'Destroyed while moving',
  mine: 'Set off a mine',
  probe: 'Found hidden mines',
};

/** The hexes of a move that ended early; a slide counts those driven too. */
export function stoppedAfter({
  cause,
  hexesMoved,
}: Pick<IMovementInterruptedPayload, 'cause' | 'hexesMoved'>): string {
  const slid = cause === 'skid' || cause === 'sideslip';
  return `${plural(hexesMoved, 'hex', 'hexes')}${slid ? ' in all' : ''}`;
}

function formatMovementInterrupted(event: IGameEvent): IEventFormatParts {
  const stop = event.payload as IMovementInterruptedPayload;
  const { unitId, cause, hexesMoved } = stop;
  const how = STOPPED[cause] ?? 'Stopped while moving';
  return {
    unitId,
    text: hexesMoved === undefined ? how : `${how} (${stoppedAfter(stop)})`,
  };
}

function formatMovementInvalid(event: IGameEvent): IEventFormatParts {
  const payload = event.payload as {
    unitId: string;
    reason: string;
    details?: string;
  };
  return {
    unitId: payload.unitId,
    text: `Movement blocked: ${payload.details ?? payload.reason}`,
  };
}

/** The roll an attack needs, unless hidden information cut it. */
function needs(toHitNumber: number | undefined): string {
  return toHitNumber === undefined ? '' : `, needs ${toHitNumber}+`;
}

/** What indirect fire adds to the roll, unless hidden information cut it. */
function indirectPenalty(toHitPenalty: number | undefined): string {
  return toHitPenalty === undefined ? '' : ` (+${toHitPenalty} TN)`;
}

function formatAttackDeclared(
  event: IGameEvent,
  { unitName }: IEventFormatContext,
): IEventFormatParts {
  const payload = event.payload as {
    attackerId: string;
    targetId?: string;
    weapons?: readonly string[];
    toHitNumber?: number;
    weaponAttacks?: IAttackDeclaredPayload['weaponAttacks'];
    aimedLocation?: IAttackDeclaredPayload['aimedLocation'];
  };
  const modes = (payload.weaponAttacks ?? [])
    .map((weapon) => {
      const shots = shotsOfMode(weapon.mode);
      if (isPopUpMineLauncher(weapon.weaponId, weapon.weaponName))
        return `, lays ${plural(shots, 'pop-up mine')}`;
      if (shots > 1) return `, ${weapon.weaponName} fires ${shots} shots`;
      if (weapon.mode === 'Pulse')
        return `, ${weapon.weaponName} in Pulse mode`;
      return weapon.mode === 'Cluster'
        ? `, ${weapon.weaponName} with a cluster round`
        : '';
    })
    .join('');
  // Weapons may aim apart, so every location aimed at is named once.
  const aimed = Array.from(
    new Set(
      [payload, ...(payload.weaponAttacks ?? [])].flatMap(
        ({ aimedLocation }) => aimedLocation ?? [],
      ),
    ),
    (location) => `the ${recordSheetWeaponLocationLabels(location).full}`,
  ).join(' and ');
  const calls = (payload.weaponAttacks ?? [])
    .flatMap(({ weaponName, calledShotDirection: at }) =>
      at ? [`, ${weaponName} called ${at}`] : [],
    )
    .join('');
  // A target this viewer cannot name is left out, not shown as an id.
  const target =
    payload.targetId && unitName(payload.targetId) !== payload.targetId
      ? ` at ${unitName(payload.targetId)}`
      : '';
  // Hidden information can cut what was fired and how well.
  const shots = payload.weapons
    ? `Aimed ${plural(payload.weapons.length, 'weapon')}`
    : 'Fired';
  return {
    unitId: payload.attackerId,
    text: `${shots}${target}${needs(payload.toHitNumber)}${modes}${calls}${aimed ? `, aimed at ${aimed}` : ''}`,
  };
}

function formatAttackResolved(
  event: IGameEvent,
  { weaponLookup }: IEventFormatContext,
): IEventFormatParts {
  const payload = event.payload as {
    attackerId: string;
    weaponId?: string;
    hit: boolean;
    roll: number;
    toHitNumber?: number;
    damage?: number;
    targetHeat?: number;
    location?: string;
    hitGroups?: readonly IHitGroup[];
    attackerArc?: 'front' | 'left' | 'right' | 'rear';
  };
  const weaponLabel = payload.weaponId
    ? shotWeaponName(weaponLookup, payload.attackerId, payload.weaponId)
    : 'Attack';
  const arcSuffix = payload.attackerArc ? ` [${payload.attackerArc} arc]` : '';
  const roll = rollComparison(payload.roll, payload.toHitNumber);
  const detail = payload.hit ? formatAttackHitDetail(payload) : '';
  const outcome = `${weaponLabel} ${payload.hit ? 'HIT' : 'MISSED'}${roll}${detail}${arcSuffix}`;

  return {
    unitId: payload.attackerId,
    text: outcome,
    icon: payload.hit ? 'attack' : 'miss',
  };
}

function formatPhysicalAttackDeclared(
  event: IGameEvent,
  { unitName }: IEventFormatContext,
): IEventFormatParts {
  const payload = event.payload as IPhysicalAttackDeclaredPayload;
  const limbSuffix = payload.limb ? ` (${payload.limb})` : '';
  // Picking a club up is aimed at no one, and only a girder is rolled for.
  const aim =
    payload.attackType === 'find-club' || payload.targetId === undefined
      ? ''
      : ` vs ${unitName(payload.targetId)}`;
  const need =
    payload.attackType === 'find-club' && payload.toHitNumber === 0
      ? ''
      : needs(payload.toHitNumber);
  return {
    unitId: payload.attackerId,
    text: `Physical attack declared: ${physicalAttackTypeLabel(payload.attackType)}${limbSuffix}${aim}${need}`,
  };
}

/** Who the attack dropped on whom. A hidden unit is not named. */
function fallOnUnitNote(
  { damage, hit, roll, targetId, toHitNumber, unitId }: IFallOnUnit,
  unitName: IEventFormatContext['unitName'],
): string {
  const [faller, below] = [unitId, targetId].map((id) =>
    unitName(id) === id ? 'an unidentified unit' : unitName(id),
  );
  const comparison =
    roll === undefined ? ' (automatic)' : rollComparison(roll, toHitNumber);
  return hit
    ? `. ${faller} falls on ${below}${comparison} for ${damage} damage`
    : `. ${faller} falls past ${below}${comparison}`;
}

/** A chain whip's grapple of a limb, or the roll that keeps the grip. */
function chainWhipGripText(
  {
    chainWhipGrapple,
    hit,
    roll,
    targetId,
    toHitNumber,
  }: IPhysicalAttackResolvedPayload,
  unitName: IEventFormatContext['unitName'],
): string {
  const held =
    unitName(targetId) === targetId
      ? 'an unidentified unit'
      : unitName(targetId);
  const comparison = rollComparison(roll, toHitNumber);
  if (chainWhipGrapple?.check === 'hold')
    return hit
      ? `Chain whip keeps its grip on ${held}${comparison}`
      : `Chain whip loses its grip: ${held} is free${comparison}`;
  return hit
    ? `Chain whip grapple: ${chainWhipGrapple?.attackerArm} arm holds ${held}'s ${chainWhipGrapple?.targetArm ? `${chainWhipGrapple.targetArm} arm` : 'legs'}${comparison}`
    : `Chain whip grapple MISSED${comparison}`;
}

function formatPhysicalAttackResolved(
  event: IGameEvent,
  { unitName }: IEventFormatContext,
): IEventFormatParts {
  const payload = event.payload as IPhysicalAttackResolvedPayload;
  const text = payload.chainWhipGrapple
    ? chainWhipGripText(payload, unitName)
    : payload.foundClub
      ? `Picked up a ${IMPROVISED_CLUB_NAMES[payload.foundClub]}`
      : payload.hit
        ? `${formatPhysicalAttackHit(payload)}${payload.clubLost ? '. The club is lost' : ''}`
        : isDeclinedWithoutRoll(payload)
          ? `Physical ${physicalAttackTypeLabel(payload.attackType)} declined (no roll)`
          : `Physical ${physicalAttackTypeLabel(payload.attackType)} MISSED${rollComparison(payload.roll, payload.toHitNumber)}`;

  return {
    unitId: payload.attackerId,
    text: [
      text,
      ...(payload.fallsOnUnits ?? []).map((fall) =>
        fallOnUnitNote(fall, unitName),
      ),
    ].join(''),
    icon: payload.hit ? 'attack' : 'miss',
  };
}

/**
 * An attack refused before any roll carries no finite to-hit number: live
 * events hold `Infinity`, persisted copies hold `null` (JSON cannot store
 * `Infinity`). The wording stays generic so the refusal reason and any
 * limb or location detail in the payload are never shown. A number that is
 * absent was cut by hidden information: that attack was rolled for.
 */
function isDeclinedWithoutRoll(
  payload: IPhysicalAttackResolvedPayload,
): boolean {
  const toHitNumber: unknown = payload.toHitNumber;
  return toHitNumber !== undefined && !Number.isFinite(toHitNumber);
}

function formatPhysicalAttackHit(
  payload: IPhysicalAttackResolvedPayload,
): string {
  // Earlier automatic hits carry the zero pair without the explicit flag.
  const automatic =
    payload.automaticHit || (payload.roll === 0 && payload.toHitNumber === 0);
  const result = automatic
    ? ' (automatic)'
    : rollComparison(payload.roll, payload.toHitNumber);
  return `Physical ${physicalAttackTypeLabel(payload.attackType)} HIT${result}${formatAttackHitDetail(payload)}`;
}

function formatDamageApplied(
  event: IGameEvent,
  { unitName }: IEventFormatContext,
): IEventFormatParts {
  const payload = event.payload as IDamageAppliedPayload;
  return {
    unitId: payload.unitId,
    text:
      formatDamageEntry(payload, unitName) +
      shieldNote(payload) +
      mountNote(payload),
  };
}

/** Whether the hit jammed the location's directional mount. */
function mountNote({ mountJamRoll: roll }: IDamageAppliedPayload): string {
  return roll === undefined
    ? ''
    : ` · mount ${mountJams(roll) ? 'jammed' : 'still turns'} (rolled ${roll})`;
}

/** What shields took of the hit before it reached the location. */
function shieldNote({ shieldAbsorbed }: IDamageAppliedPayload): string {
  return (shieldAbsorbed ?? [])
    .map(
      ({ arm, absorbed }) =>
        ` · ${humanLocation(arm)} shield stopped ${absorbed}`,
    )
    .join('');
}

const HEAT_FROM: Partial<Record<IHeatPayload['source'], string>> = {
  movement: ' from moving',
  firing: ' from firing',
  weapons: ' from firing',
  engine_hit: ' from engine damage',
  stealth_armor: ' from stealth armor',
  environment: ' from surroundings',
  external: ' from an attack',
};

function formatHeatGenerated(event: IGameEvent): IEventFormatParts {
  const payload = event.payload as {
    unitId: string;
    amount: number;
    source?: IHeatPayload['source'];
    newTotal: number;
  };
  return {
    unitId: payload.unitId,
    text: `Heat +${payload.amount}${(payload.source && HEAT_FROM[payload.source]) ?? ''} (total: ${payload.newTotal})`,
  };
}

function formatHeatDissipated(event: IGameEvent): IEventFormatParts {
  const payload = event.payload as {
    unitId: string;
    amount: number;
    newTotal: number;
  };
  return {
    unitId: payload.unitId,
    text: `Cooled ${Math.abs(payload.amount)} heat (total: ${payload.newTotal})`,
  };
}

function formatCriticalHit(event: IGameEvent): IEventFormatParts {
  const payload = event.payload as { unitId: string };
  return { unitId: payload.unitId, text: 'Critical hit!' };
}

function formatCriticalHitResolved(
  event: IGameEvent,
  { unitName }: IEventFormatContext,
): IEventFormatParts {
  const payload = event.payload as ICriticalHitResolvedPayload;
  return {
    unitId: payload.unitId,
    text: formatCriticalEntry(payload, unitName),
  };
}

function formatComponentDestroyed(event: IGameEvent): IEventFormatParts {
  const payload = event.payload as IComponentDestroyedPayload;
  const component =
    payload.componentName ||
    payload.componentType?.replace(/_/g, ' ') ||
    'Component';
  const location = payload.location
    ? ' in ' + humanLocation(payload.location)
    : '';
  return {
    unitId: payload.unitId,
    text: `${component} ${criticalOutcome({ ...payload, destroyed: true })}${location}`,
  };
}

function formatUnitDestroyed(
  event: IGameEvent,
  { unitName }: IEventFormatContext,
): IEventFormatParts {
  const payload = event.payload as IUnitDestroyedPayload;
  return {
    unitId: payload.unitId,
    text: formatUnitDestroyedEntry(payload, unitName),
  };
}

function formatPilotHit(
  event: IGameEvent,
  { unitName }: IEventFormatContext,
): IEventFormatParts {
  const payload = event.payload as IPilotHitPayload;
  return {
    unitId: payload.unitId,
    text: formatPilotHitEntry(payload, unitName),
  };
}

function formatMoraleShift(
  event: IGameEvent,
  { sides }: IEventFormatContext,
): IEventFormatParts {
  const { side, from, to, cause } = event.payload as IMoraleShiftedPayload;
  // Older or partially disclosed entries may only have the event name.
  if (
    !ALL_GAME_SIDES.includes(side) ||
    !MORALE_LEVELS.includes(from) ||
    !MORALE_LEVELS.includes(to)
  )
    return { text: 'Morale shifted' };
  const change = `${moraleLabel(from)} → ${moraleLabel(to)}`;
  const detail = typeof cause === 'string' && cause ? ` (${cause})` : '';
  return {
    side,
    text: `${turnSideLabel(side, sides)} morale · ${change}${detail}`,
  };
}

function formatGameEnded(
  event: IGameEvent,
  { sides }: IEventFormatContext,
): IEventFormatParts {
  const { winner, reason } = event.payload as IGameEndedPayload;
  const outcome =
    winner === 'draw' || ALL_GAME_SIDES.includes(winner)
      ? ` · ${battleOutcomeLabel(winner, sides)}`
      : '';
  const detail =
    typeof reason === 'string' && reason ? ` (${logEndReason(reason)})` : '';
  return { text: `Game ended${outcome}${detail}` };
}

function formatPilotingTriggered({ payload }: IGameEvent): IEventFormatParts {
  const check = payload as IPSRTriggeredPayload;
  return { unitId: check.unitId, text: pilotingTriggerText(check) };
}

function formatPilotingResolved({ payload }: IGameEvent): IEventFormatParts {
  const check = payload as IPSRResolvedPayload;
  return { unitId: check.unitId, text: pilotingResultText(check) };
}

function formatFall({ payload }: IGameEvent): IEventFormatParts {
  const fall = payload as IUnitFellPayload;
  return { unitId: fall.unitId, text: fallText(fall) };
}

function formatIndirectFireSpotterSelected(
  event: IGameEvent,
  { unitName }: IEventFormatContext,
): IEventFormatParts {
  const payload =
    event.payload as IViewedSpotterPayload<IIndirectFireSpotterSelectedPayload>;
  const spotter = payload.spotterId
    ? unitName(payload.spotterId)
    : UNSEEN_SPOTTER_NAME;
  return {
    unitId: payload.attackerId,
    text: `Indirect fire: spotted by ${spotter}${indirectPenalty(payload.toHitPenalty)}`,
  };
}

function formatIndirectFireNarcOverride(event: IGameEvent): IEventFormatParts {
  const payload = event.payload as {
    attackerId: string;
    basis?: 'narc' | 'inarc';
    toHitPenalty?: number;
  };
  return {
    unitId: payload.attackerId,
    text: `Indirect fire: ${payload.basis ? `${payload.basis} ` : ''}beacon override on target${indirectPenalty(payload.toHitPenalty)}`,
  };
}

function formatIndirectFireForwardObserver(
  event: IGameEvent,
  { unitName }: IEventFormatContext,
): IEventFormatParts {
  const payload =
    event.payload as IViewedSpotterPayload<IIndirectFireForwardObserverPayload>;
  const observer = payload.spotterId
    ? `Forward Observer ${unitName(payload.spotterId)}`
    : 'an unseen Forward Observer';
  return {
    unitId: payload.attackerId,
    text: `Indirect fire: ${observer} cancels walking penalty`,
  };
}

function formatIndirectFireSpotterLost(
  event: IGameEvent,
  { unitName }: IEventFormatContext,
): IEventFormatParts {
  const payload =
    event.payload as IViewedSpotterPayload<IIndirectFireSpotterLostPayload>;
  const spotter = payload.spotterId
    ? `spotter ${unitName(payload.spotterId)}`
    : UNSEEN_SPOTTER_NAME;
  return {
    unitId: payload.attackerId,
    text: `Indirect fire: ${spotter} lost — attack misses${payload.reason ? ` (${payload.reason})` : ''}`,
  };
}

// Locks name only the unit present in the delivered payload. A redacted
// event keeps the stage label without borrowing an identity from the roster.
function orderLock(text: string): EventFormatter {
  return ({ payload }) => ({
    text,
    unitId: 'unitId' in payload ? payload.unitId : undefined,
  });
}

const formatAttackLocked: EventFormatter = (event, context) => {
  const { clearTurretJam, clearedWeaponJam } =
    event.payload as IAttackLockedPayload;
  return orderLock(
    clearedWeaponJam
      ? 'Weapon jam cleared'
      : clearTurretJam
        ? 'Turret jam cleared'
        : 'Shooting locked',
  )(event, context);
};

const EVENT_FORMATTERS: Partial<Record<GameEventType, EventFormatter>> = {
  [GameEventType.TurnStarted]: formatTurnStarted,
  [GameEventType.PhaseChanged]: formatPhaseChanged,
  [GameEventType.InitiativeRolled]: formatInitiativeRolled,
  [GameEventType.InitiativeOrderSet]: formatInitiativeOrder,
  [GameEventType.MovementDeclared]: formatMovementDeclared,
  [GameEventType.MovementLocked]: orderLock('Movement locked'),
  [GameEventType.MovementInterrupted]: formatMovementInterrupted,
  [GameEventType.AttackLocked]: formatAttackLocked,
  [GameEventType.PhysicalAttackLocked]: orderLock('Melee locked'),
  [GameEventType.MovementInvalid]: formatMovementInvalid,
  [GameEventType.RuntimeMovementStateChanged]:
    formatRuntimeMovementStateChangedEvent,
  [GameEventType.AttackDeclared]: formatAttackDeclared,
  [GameEventType.AttackResolved]: formatAttackResolved,
  [GameEventType.HexAttackResolved]: (event, { unitName, sides }) => ({
    ...formatCondition(event, unitName, sides)!,
    icon: (event.payload as { hit: boolean }).hit ? 'attack' : 'miss',
  }),
  [GameEventType.PhysicalAttackDeclared]: formatPhysicalAttackDeclared,
  [GameEventType.PhysicalAttackResolved]: formatPhysicalAttackResolved,
  [GameEventType.DamageApplied]: formatDamageApplied,
  [GameEventType.HeatGenerated]: formatHeatGenerated,
  [GameEventType.HeatDissipated]: formatHeatDissipated,
  [GameEventType.CriticalHit]: formatCriticalHit,
  [GameEventType.CriticalHitResolved]: formatCriticalHitResolved,
  [GameEventType.UnitDestroyed]: formatUnitDestroyed,
  [GameEventType.ComponentDestroyed]: formatComponentDestroyed,
  [GameEventType.PilotHit]: formatPilotHit,
  [GameEventType.PSRTriggered]: formatPilotingTriggered,
  [GameEventType.PSRResolved]: formatPilotingResolved,
  [GameEventType.UnitFell]: formatFall,
  [GameEventType.MoraleShifted]: formatMoraleShift,
  [GameEventType.GameEnded]: formatGameEnded,
  [GameEventType.IndirectFireSpotterSelected]:
    formatIndirectFireSpotterSelected,
  [GameEventType.IndirectFireNarcOverride]: formatIndirectFireNarcOverride,
  [GameEventType.IndirectFireForwardObserver]:
    formatIndirectFireForwardObserver,
  [GameEventType.IndirectFireSpotterLost]: formatIndirectFireSpotterLost,
};

export function formatEvent(
  event: IGameEvent,
  weaponLookup: Record<string, string> = {},
  actorLookup: Record<string, string> = {},
  battle: Partial<
    Pick<IEventFormatContext, 'sides' | 'order' | 'openBattle' | 'board'>
  > = {},
): IFormattedEvent {
  const unitName = (unitId: string): string => actorLookup[unitId] ?? unitId;
  const { sides = [], order, openBattle, board } = battle;
  const formatter = EVENT_FORMATTERS[event.type];
  const formatted: IEventFormatParts = formatter
    ? formatter(event, { weaponLookup, unitName, sides, order, openBattle })
    : (formatCondition(
        event,
        (unitId) => actorLookup[unitId] ?? 'an unidentified unit',
        sides,
        board,
      ) ?? {
        text:
          event.type.charAt(0).toUpperCase() +
          event.type.slice(1).replace(/_/g, ' '),
      });

  return {
    id: event.id,
    turn: event.turn,
    phase: event.phase,
    text: formatted.text + edgeNote(event),
    icon: formatted.icon ?? getEventIcon(event.type),
    side: formatted.side,
    unitId: formatted.unitId,
    timestamp: event.timestamp,
  };
}
