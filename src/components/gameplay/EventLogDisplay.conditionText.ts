import type { MapEdge } from '@/types/gameplay/GameSessionStatusEvents';
import type { ObjectiveSide } from '@/types/scenario/ScenarioInterfaces';
import type { IBoardSize } from '@/utils/gameplay/boardShape';

import {
  clearedInTheOpen,
  isMinefieldFound,
} from '@/lib/battle-session/hiddenMinefields';
/**
 * Battle-log sentences for everything outside the move, shoot, damage and
 * heat cycle: explosions, stand-ups, shutdowns, vehicles, infantry,
 * objectives and withdrawals.
 *
 * Redacted and imported events can lack any field, so a sentence is used
 * only when it is complete. Otherwise the row says what kind of event it was.
 */
import { ammoBinTitle } from '@/lib/campaign/repair/partDisplayName';
import { unitLocationDisplayLabel } from '@/lib/campaign/repair/repairLabels';
import {
  GameEventType,
  GameSide,
  type IAircraftCrashedPayload,
  type IAmmoConsumedPayload,
  type IAmmoExplosionPayload,
  type IAMSInterceptionPayload,
  type ICommandResultPublishedPayload,
  type IDesignatorMarkerAppliedPayload,
  type IEmpMinefieldEffectAppliedPayload,
  type IFacingChangedPayload,
  type IStealthArmorSwitchedPayload,
  type IUnitOrderGivenPayload,
  type IWeaponJamChangedPayload,
  type UnitOrder,
  type IEquipmentSwitchedPayload,
  type IC3NetworkChosenPayload,
  type IBlueShieldCheckedPayload,
  type IRadicalHeatSinksCheckedPayload,
  type ISearchlightCheckedPayload,
  type IGhostTargetRolledPayload,
  type ICoolingFlawCheckedPayload,
  type IForcedWithdrawalTriggeredPayload,
  type IGameEvent,
  type IHeatEffectAppliedPayload,
  type ILegAttackPayload,
  type ILegAttackResolvedPayload,
  type ILocationDestroyedPayload,
  type ILocationBreachedPayload,
  type IMinefieldChangedPayload,
  type IMotiveDamagedPayload,
  type IMotivePenaltyAppliedPayload,
  type INeuralInterfaceStateChangedPayload,
  type IObjectiveCapturedPayload,
  type IObjectiveLostPayload,
  type IObjectiveProgressPayload,
  type IVictoryPointsScoredPayload,
  type IVictoryProposalChangedPayload,
  type IRetreatTriggeredPayload,
  type IShutdownCheckPayload,
  type ISpottingDeclaredPayload,
  type IArtilleryFiredPayload,
  type IHexAttackDeclaredPayload,
  type HexTargetKind,
  type StructureKind,
  type IHexAttackResolvedPayload,
  type IPilotWakeUpRolledPayload,
  type IConsciousnessRolledPayload,
  type IStartupAttemptPayload,
  type IStealthBonusPayload,
  type ISwarmAttachedPayload,
  type ISwarmDamagePayload,
  type ISwarmDismountedPayload,
  type IRedactedAMSInterceptionPayload,
  type ITerrainChangedPayload,
  type ITransferDamagePayload,
  type ITrooperKilledPayload,
  type ITurretLockedPayload,
  type IGmCorrectionAppliedPayload,
  type IPlayerDeviceChangedPayload,
  type IUnitControlChangedPayload,
  type IUnitRevealedPayload,
  type IUnitEjectedPayload,
  type IArrivalHexChosenPayload,
  type ITunnelExitChosenPayload,
  type IUnitCameUpPayload,
  type IUnitArrivedPayload,
  type IUnitBoardedPayload,
  type IUnitGotOffPayload,
  type IUnitRetreatedPayload,
  type IUnitShockedPayload,
  type IUnitStoodPayload,
  type IVehicleCrewStunnedPayload,
  type IVehicleImmobilizedPayload,
  type IVibroClawAttackResolvedPayload,
  type IVTOLCrashCheckPayload,
  type IWithdrawalDeclaredPayload,
} from '@/types/gameplay';
import {
  ammoDumpOrderBin,
  CREW_SWAP_ORDER_ID,
  RADICAL_HEAT_SINKS_ORDER_ID,
  shieldOrder,
  vibrobladeOrderArm,
} from '@/types/gameplay/GameSessionStatusEvents';
import { plural } from '@/utils/formatting/plural';
import { isBombing } from '@/utils/gameplay/aerospace/bombs';
import { isArcArmorKey } from '@/utils/gameplay/aerospace/state';
import {
  ammoFeedOrderText,
  isAmmoFeedOrder,
} from '@/utils/gameplay/ammoFeedOrder';
import { isCoolantPodBin } from '@/utils/gameplay/ammoTracking/state';
import { ARM_FLIP_ORDER_ID, armFlipOrderText } from '@/utils/gameplay/armFlip';
import { stalkedBy } from '@/utils/gameplay/bloodStalker';
import {
  coolantPodOrder,
  type CoolantPodMode,
} from '@/utils/gameplay/coolantPods';
import {
  isMountOrder,
  mountOrderText,
} from '@/utils/gameplay/directionalTorsoMounts';
import {
  GHOST_TARGET_GEAR_NAME,
  ghostTargetOrder,
  ghostTargetSwitch,
  ghostTargetOrderText,
} from '@/utils/gameplay/ghostTargetState';
import {
  isTrooperLocation,
  PLATOON_LOCATION,
} from '@/utils/gameplay/infantry/smallUnitLocations';
import {
  isSearchlightOrder,
  litByUntoldOrder,
  searchlightOrderText,
} from '@/utils/gameplay/searchlights';

import { roundLabel } from './battleLog/roundLabel';
import { humanLocation } from './damageFeedback';
import { FACING_LABELS } from './FacingPicker.model';
import { edgeName, shownFacing } from './HexMapDisplay/projection';
import { rollComparison } from './rollReadout';
import { turnSideLabel } from './turnSequence/turnPresentation';

/** What a terrain change row says happened to the hex. */
const TERRAIN_CHANGE_TEXT: Record<ITerrainChangedPayload['reason'], string> = {
  battlefield_wreckage: 'Wreckage left',
  damageable_cover_hit: 'Cover damaged',
  weapons_fire: 'Terrain damaged',
  ice_broken: 'Ice broke',
  fire: 'Fire',
  smoke: 'Smoke changed',
  melted: 'Snow or ice melted',
};

/** Whether a hit meant to light the hex did, with its roll. */
function lightingText({
  hit,
  ignitionRoll,
  ignitionNumber,
}: IHexAttackResolvedPayload): string {
  if (!hit || ignitionNumber === undefined) return '';
  const lit = (ignitionRoll ?? ignitionNumber) >= ignitionNumber;
  return `, ${lit ? 'set it on fire' : 'no fire'}${ignitionRoll === undefined ? '' : rollComparison(ignitionRoll, ignitionNumber)}`;
}

/** What became of one bomb of a run. */
function bombText(p: IHexAttackResolvedPayload): string {
  const hex = `${p.hex.q},${p.hex.r}`;
  const fell = p.landed
    ? `fell at ${p.landed.q},${p.landed.r}`
    : 'fell off the map';
  return `${p.weaponName} ${p.hit ? `hit ${hex}` : `missed ${hex} and ${fell}`}${rollComparison(p.roll, p.toHitNumber)}`;
}

type UnitName = (unitId: string) => string;

interface IConditionText {
  /** What the row says when the event carries too little to go on. */
  readonly label: string;
  readonly text?: (
    event: IGameEvent,
    unitName: UnitName,
    sides: readonly GameSide[],
    board?: IBoardSize,
  ) => string;
  /** The payload field naming the unit that acted. */
  readonly actor?: 'unitId' | 'attackerId' | 'defenderId';
}

function condition<TPayload>(
  label: string,
  text?: (
    payload: TPayload,
    unitName: UnitName,
    sides: readonly GameSide[],
    board?: IBoardSize,
  ) => string,
  actor: IConditionText['actor'] = 'unitId',
): IConditionText {
  return {
    label,
    actor,
    text:
      text &&
      ((event, unitName, sides, board) =>
        text(event.payload as TPayload, unitName, sides, board)),
  };
}

const HEX_TARGET: Record<HexTargetKind | StructureKind, string> = {
  woods: 'woods at',
  ice: 'ice at',
  building: 'building at',
  bridge: 'bridge at',
  'fuel-tank': 'fuel tank at',
  ignite: 'hex',
  artillery: 'hex',
  'micro-bomb': 'hex',
};

/** What a shot at a hex did; an artillery shell that misses lands elsewhere. */
function hexShotEffect(p: IHexAttackResolvedPayload): string {
  if (p.homing && !p.homing.targetId) return ': no unit marked by TAG nearby';
  if (p.homing && !p.hit) return '';
  if (p.hit && p.round === 'fascam') return ' and laid mines';
  if (p.hit && p.round === 'smoke') return ' and laid smoke';
  if (p.hit && p.round === 'flechette') return ' with flechettes';
  if (p.hit) return ` for ${p.damage}`;
  if (p.flak && p.landed) return ` and burst at ${p.landed.q},${p.landed.r}`;
  if (p.landed) return ` and landed at ${p.landed.q},${p.landed.r}`;
  return p.targetKind === 'artillery' ? ' and landed off the map' : '';
}

const words = (value: string): string => value.replace(/[_-]/g, ' ');

/** Of an enemy only that it leaves is known, not where to. */
const withdrawingText = (
  { edge }: { readonly edge?: MapEdge },
  _unitName: UnitName,
  _sides: readonly GameSide[],
  board?: IBoardSize,
): string => (edge ? `Withdrawing: ${edgeName(edge, board)}` : 'Withdrawing');

const objectiveSide = (side: ObjectiveSide): string => {
  if (side === 'player') return turnSideLabel(GameSide.Player);
  if (side === 'opponent') return turnSideLabel(GameSide.Opponent);
  return 'Nobody';
};

const HEAT_EFFECTS: Record<IHeatEffectAppliedPayload['effect'], string> = {
  movement_penalty: 'Slowed by heat',
  attack_penalty: 'Aim spoiled by heat',
  shutdown_check: 'Must avoid a heat shutdown',
  shutdown: 'Shut down from heat',
  pilot_damage: 'Pilot hurt by heat',
  ammo_explosion_risk: 'Ammo may explode from heat',
};

export const IMMOBILIZED_BY: Record<
  IVehicleImmobilizedPayload['cause'],
  string
> = {
  motive_roll: 'motive damage',
  aggravation: 'worsening motive damage',
  rotor_destroyed: 'rotor destroyed',
  engine_destroyed: 'engine destroyed',
  crew_killed: 'crew killed',
};

export const DISMOUNTED_BY: Record<ISwarmDismountedPayload['cause'], string> = {
  dismount_roll: 'shaken off',
  go_prone_dislodgement: 'knocked loose',
  squad_destroyed: 'squad destroyed',
  target_destroyed: 'target destroyed',
  let_go: 'let go',
  host_jumped: 'thrown off by the jump',
  host_fell: 'thrown off by the fall',
  host_in_fire: 'driven off by the fire',
  host_in_deep_water: 'drowned in deep water',
};

const REVEALED: Record<IUnitRevealedPayload['detail'], string> = {
  contact: 'The game master revealed its position',
  identified: 'The game master revealed its position and rough condition',
  exact: 'The game master revealed everything about it',
};

const FOUND: Record<IUnitRevealedPayload['detail'], string> = {
  contact: 'Came into sight: its position is known',
  identified: 'Identified: its position and rough condition are known',
  exact: 'Fully known',
};

export const DEVICE_CHANGE_TEXT = 'switched devices. They kept their seat';

export const COMMAND_RETURNED_TEXT = 'Command changed: player is back';

const COMMAND_CHANGED_BY: Record<IUnitControlChangedPayload['reason'], string> =
  {
    'owner-disconnected':
      'Command changed: player is away, a teammate stands in',
    'controller-disconnected':
      'Command changed: stand-in is away, another teammate stands in',
    'owner-returned': COMMAND_RETURNED_TEXT,
    'given-to-computer':
      'Command changed: player is away, the computer stands in',
  };

function correctedLocation({
  location,
  armor,
  structure,
}: Extract<IGmCorrectionAppliedPayload, { family: 'damage' }>): string {
  const place = unitLocationDisplayLabel(location);
  if (location === PLATOON_LOCATION) return `${place}: ${structure}`;
  if (isTrooperLocation(location))
    return structure === 0 ? `${place} killed` : `${place}: armor ${armor}`;
  if (structure === 0) return `${place} destroyed`;
  const inside = isArcArmorKey(location) ? 'structural integrity' : 'structure';
  return `${place}: armor ${armor}, ${inside} ${structure}`;
}

/** What an attack did, in points the record sheet lost. */
function attackDid({
  hit,
  location,
  damage,
  groups,
}: Partial<
  Pick<
    Extract<IGmCorrectionAppliedPayload, { family: 'attack' }>,
    'hit' | 'location' | 'damage'
  > & { readonly groups: readonly unknown[] }
>): string {
  if (!hit) return 'Miss';
  if (damage === undefined || location === undefined) return 'Hit';
  if (location === PLATOON_LOCATION) return plural(damage, 'trooper');
  return `${plural(damage, 'point')} at ${groups ? 'several locations' : unitLocationDisplayLabel(location)}`;
}

/**
 * What a game master set, without saying who or why. Hidden information can
 * cut the new value from the event; then only what kind of value it was.
 */
export function gmCorrectionText(
  p: IGmCorrectionAppliedPayload,
  unitName: UnitName,
  sides: readonly GameSide[],
  board?: IBoardSize,
): string {
  switch (p.family) {
    case 'heat':
      return p.heat === undefined ? 'Heat corrected' : `Heat: ${p.heat}`;
    case 'position-facing':
      return `Placed: ${p.position.q},${p.position.r} ${FACING_LABELS[shownFacing(p.facing, board)]}`;
    case 'damage':
      if (p.location === undefined) return 'Damage corrected';
      return correctedLocation(p);
    case 'ammo':
      if (p.remainingRounds === undefined) return 'Ammo corrected';
      return [
        'Ammo',
        // The icon in front of the row says "Ammo" already.
        ammoBinTitle(p.binId)?.replace(/ Ammo(?=,|$)/, ''),
        plural(p.remainingRounds, 'round'),
      ]
        .filter(Boolean)
        .join(': ');
    case 'initiative':
      return `Initiative: ${turnSideLabel(p.winner, sides)} won, ${turnSideLabel(p.firstMover, sides)} moves first`;
    case 'rescue':
      return 'Rescued from the battlefield';
    case 'objective':
      return `Objective: ${objectiveSide(p.controlSide)} holds it, ${plural(p.holdProgress, 'round')} held`;
    case 'attack': {
      const by = p.attackerId ? ` by ${unitName(p.attackerId)}` : '';
      // Hidden information can cut what the attack did.
      if (typeof p.hit !== 'boolean') return `Attack${by} corrected`;
      // Older recordings do not hold what it did before.
      const before = p.was ? ` instead of ${attackDid(p.was)}` : '';
      return `Attack${by}: ${attackDid(p)}${before}`;
    }
    case 'equipment':
      // Hidden information can cut which piece it was.
      return p.componentName && p.location
        ? `${p.componentName}, ${humanLocation(p.location)}: hit taken back`
        : 'Critical hit taken back';
  }
}

/** What shocked the unit. Fog keeps it from who does not know the shooter. */
export const shockName = ({ source }: Partial<IUnitShockedPayload>): string =>
  source === undefined
    ? 'Shock'
    : source === 'discharge-armor'
      ? 'Discharge'
      : 'Taser';

/**
 * What a taser or a discharge did, and for how many turns: `before` and `after`
 * stand around the number.
 */
export const shockOutcome = (
  { effect, turns, location }: IUnitShockedPayload,
  before: string,
  after: string,
): string => {
  const lasting = turns ? before + turns + after : '';
  switch (effect) {
    case 'none':
      return 'no effect';
    case 'interference':
      return `systems disrupted${lasting}`;
    case 'shutdown':
      return `shut down${lasting}`;
    case 'feedback':
      return `feedback${lasting}`;
    case 'trooper-lost':
      return location ? `${humanLocation(location)} killed` : 'trooper killed';
  }
};

function crashText({ damage, landing, lost }: IAircraftCrashedPayload): string {
  const roll = landing
    ? rollComparison(landing.roll, landing.targetNumber)
    : '';
  if (lost)
    return lost === 'water' ? 'Crashed into water' : 'Crashed off the map';
  if (landing?.passed) return `Landed in an emergency${roll}`;
  return `${landing ? 'Failed to land' : 'Crashed'}: ${damage} damage${roll}`;
}

function flightText(p: IVTOLCrashCheckPayload): string {
  const roll =
    p.roll === undefined ? '' : ` (rolled ${p.roll} against ${p.targetNumber})`;
  if (p.result === 'landed') return `Made a forced landing${roll}`;
  if (p.result === 'dropped')
    return `Dropped to altitude ${p.altitudeAfter}${roll}`;
  return `Crashed from altitude ${p.altitude}: ${p.fallDamage} damage${roll}`;
}

const UNIT_ORDER_LOG_TEXT: Readonly<Record<UnitOrder, string>> = {
  ecm: 'ECM suite on ECM from next round',
  eccm: 'ECM suite on ECCM from next round',
  'ecm-eccm': 'ECM suite on ECM & ECCM from next round',
  'ecm-off': 'ECM suite off from next round',
  'ghost-targets': 'ECM suite to Ghost Targets from next round',
  'ecm-ghost': 'ECM suite to ECM & Ghost Targets from next round',
  'eccm-ghost': 'ECM suite to ECCM & Ghost Targets from next round',
  'target-long': 'Targeting set to long range from next round',
  'target-short': 'Targeting set to short range from next round',
  'shut-down': 'Shut down',
  'start-up': 'Started up',
  dodge: 'Dodging: +2 to physical attacks against it this round',
  'clear-jam': 'Clearing a jam this round',
  detonate: "Suicide implants set off; they go before this round's fire",
  'detonate-half':
    "Suicide implants of half the troopers set off; they go before this round's fire",
  'lay-charges': 'Starts laying demolition charges',
  'set-charges': 'Demolition charges set',
  'detonate-charges': 'Demolition charges explode at the end of the round',
  'lay-mines': 'Laid mines, so it does not fire this round',
  'lay-mines-after-move': 'Mines after its move: order given or taken back',
};

const GHOST_TARGET_RESULT: Readonly<
  Record<IGhostTargetRolledPayload['result'], string>
> = {
  success: '',
  failed: ': it fails',
  immune: ': its probe sees through it',
  capped: ': it has three already',
  suppressed: ': suppressed by enemy ECM',
  lapsed: ': no longer in reach',
};

/** What a ghost target did. Under fog its maker, or its target, may be missing. */
function ghostTargetText(
  p: Partial<IGhostTargetRolledPayload>,
  name: (unitId: string) => string,
): string {
  const maker = p.unitId ? name(p.unitId) : 'An unseen unit';
  const target = p.targetId ? name(p.targetId) : 'an unseen unit';
  const act = p.protects ? 'protect' : 'jam';
  const rolled =
    p.roll === undefined ? '' : `, rolled ${p.roll} vs ${p.targetNumber}`;
  const own = p.jamsItself ? '. Its stealth armor jams it as well' : '';
  return p.result === undefined
    ? `${maker} makes a ghost target${rolled}`
    : p.result === 'success'
      ? `${maker} ${act}s ${target} with a ghost target, +1 to hit${rolled}${own}`
      : `${maker} tries to ${act} ${target} with a ghost target${rolled}${GHOST_TARGET_RESULT[p.result]}${own}`;
}

const COOLANT_POD_TEXT: Readonly<Record<CoolantPodMode, string>> = {
  dump: 'uses a coolant pod this round',
  safe: 'uses its coolant pods when it runs too hot',
  efficient: 'uses its coolant pods only in full',
  off: 'keeps its coolant pods',
};

/** What an equipment order says in the log. */
function equipmentOrderText(
  p: IEquipmentSwitchedPayload,
  name: (unitId: string) => string,
): string {
  const lit = litByUntoldOrder(p);
  if (lit)
    return `${p.unitId ? name(p.unitId) : 'An unseen unit'} lights up ${lit.map(name).join(' and ')}`;
  if (p.weaponId && isSearchlightOrder(p.weaponId))
    return `${name(p.unitId)} ${searchlightOrderText(p.weaponId, p.on, name)}`;
  const ghost = ghostTargetOrder(p.weaponId);
  if (ghost) return `${name(p.unitId)} ${ghostTargetOrderText(ghost, name)}`;
  const gear = ghostTargetSwitch(p.weaponId);
  if (gear !== undefined)
    return `${name(p.unitId)} switches ghost targets ${p.on ? 'on' : 'off'} from next round (${GHOST_TARGET_GEAR_NAME[gear] ?? gear})`;
  if (p.weaponId === ARM_FLIP_ORDER_ID)
    return `${name(p.unitId)} ${armFlipOrderText(p.on)}`;
  if (p.weaponId && isAmmoFeedOrder(p.weaponId))
    return `${name(p.unitId)} ${ammoFeedOrderText(p.weaponId)}`;
  const quarry = stalkedBy(p.weaponId);
  if (quarry !== undefined) return `${name(p.unitId)} hunts ${name(quarry)}`;
  if (p.weaponId && isMountOrder(p.weaponId))
    return `${name(p.unitId)} ${mountOrderText(p.weaponId, p.on)}`;
  const shield = shieldOrder(p.weaponId);
  if (shield) {
    const held = {
      none: 'lowers its shield',
      active: 'raises its shield',
      passive: 'holds its shield at its side',
    }[shield.mode];
    return `${name(p.unitId)} ${held} (${humanLocation(shield.arm)})`;
  }
  const coolant = coolantPodOrder(p.weaponId);
  if (coolant) return `${name(p.unitId)} ${COOLANT_POD_TEXT[coolant]}`;
  if (p.weaponId === CREW_SWAP_ORDER_ID)
    return `${name(p.unitId)} ${p.on ? 'has its crew swap seats at the end of the round' : 'keeps its crew seats as they are'}`;
  return ammoDumpOrderBin(p.weaponId) !== undefined
    ? `${name(p.unitId)} ${p.on ? 'orders ammunition dumped from next round' : 'keeps the ammunition after all'}`
    : p.weaponId === RADICAL_HEAT_SINKS_ORDER_ID
      ? `${name(p.unitId)} switches its radical heat sinks ${p.on ? 'on' : 'off'}`
      : vibrobladeOrderArm(p.weaponId)
        ? `${name(p.unitId)} switches its vibroblade ${p.on ? 'on' : 'off'}`
        : p.weaponId
          ? `${name(p.unitId)} ${p.on ? 'charges a PPC capacitor' : 'lets a PPC capacitor charge go'}`
          : `${name(p.unitId)} switches its Blue Shield ${p.on ? 'on' : 'off'} from next round`;
}

const CONDITIONS: Partial<Record<GameEventType, IConditionText>> = {
  [GameEventType.TurnEnded]: {
    label: 'Round ended',
    text: ({ turn }) => `${roundLabel(turn)} ended`,
  },
  [GameEventType.CommandResultPublished]:
    condition<ICommandResultPublishedPayload>(
      'Command resolved',
      (p) => p.publicSummary,
    ),
  [GameEventType.MovementEnhancementActivated]: condition(
    'Movement boost activated',
  ),
  [GameEventType.EquipmentSwitched]: condition<IEquipmentSwitchedPayload>(
    'Equipment order',
    equipmentOrderText,
  ),
  [GameEventType.BlueShieldChecked]: condition<IBlueShieldCheckedPayload>(
    'Blue Shield',
    (p, name) =>
      p.roll === undefined
        ? `${name(p.unitId)}: Blue Shield running, round ${p.turnsUsed}`
        : `${name(p.unitId)}: Blue Shield rolled ${p.roll} vs ${p.targetNumber}, ${p.burnedOut ? 'and burned out' : 'and held'}`,
  ),
  [GameEventType.SearchlightChecked]: condition<ISearchlightCheckedPayload>(
    'Searchlight',
    (p, name) =>
      `${name(p.unitId)}: searchlight hit, rolled ${p.roll}, ${p.destroyed ? 'and was destroyed' : 'and held'}`,
  ),
  [GameEventType.GhostTargetRolled]: condition<IGhostTargetRolledPayload>(
    'Ghost target',
    ghostTargetText,
  ),
  [GameEventType.RadicalHeatSinksChecked]:
    condition<IRadicalHeatSinksCheckedPayload>(
      'Radical Heat Sinks',
      (p, name) =>
        `${name(p.unitId)}: radical heat sinks rolled ${p.roll} vs ${p.targetNumber}, ${p.failed ? 'and failed' : 'and held'}`,
    ),
  [GameEventType.CoolingFlawChecked]: condition<ICoolingFlawCheckedPayload>(
    'Flawed cooling',
    (p, name) =>
      `${name(p.unitId)}: flawed cooling rolled ${p.roll}, ${p.active ? 'and broke' : 'and held'}`,
  ),
  [GameEventType.StealthArmorSwitched]: condition<IStealthArmorSwitchedPayload>(
    'Stealth armor order',
    (p) =>
      p.on
        ? 'Stealth armor on from next round'
        : 'Stealth armor off from next round',
  ),
  [GameEventType.C3NetworkChosen]: condition<IC3NetworkChosenPayload>(
    'C3 network',
    (p, name) =>
      p.peerId === null
        ? `${name(p.unitId)} leaves its C3 network`
        : `${name(p.unitId)} links with ${name(p.peerId)}`,
  ),
  [GameEventType.UnitOrderGiven]: condition<IUnitOrderGivenPayload>(
    'Unit order',
    (p) =>
      p.order === 'detonate' && p.troopers
        ? `Suicide implants of ${p.troopers} ${p.troopers === 1 ? 'trooper' : 'troopers'} set off; they go before this round's fire`
        : p.charge
          ? `The demolition charge at ${p.charge.hex.q},${p.charge.hex.r} explodes at the end of the round, for ${p.charge.damage} damage`
          : UNIT_ORDER_LOG_TEXT[p.order],
  ),
  [GameEventType.FacingChanged]: condition<IFacingChangedPayload>(
    'Turned',
    (p) => {
      const twist = p.twist ?? p.torsoTwist;
      return twist ? `Torso twisted ${twist}` : 'Turned';
    },
  ),
  [GameEventType.HexAttackDeclared]: condition<IHexAttackDeclaredPayload>(
    'Shooting at a hex',
    (p, name) =>
      isBombing(p.targetKind) || p.targetKind === 'micro-bomb'
        ? `${name(p.attackerId)} bombs ${p.hex.q},${p.hex.r}`
        : p.targetKind === 'ignite'
          ? `${name(p.attackerId)} shoots to light ${p.hex.q},${p.hex.r}`
          : `${name(p.attackerId)} shoots at the ${HEX_TARGET[p.targetKind]} ${p.hex.q},${p.hex.r}`,
    'attackerId',
  ),
  [GameEventType.ArtilleryFired]: condition<IArtilleryFiredPayload>(
    'Artillery fired',
    (p, name) =>
      `${name(p.attackerId)} fires its ${p.weaponName}; the shell lands in round ${p.landsTurn}`,
    'attackerId',
  ),
  [GameEventType.HexAttackResolved]: condition<IHexAttackResolvedPayload>(
    'Shot at a hex',
    (p, name) =>
      isBombing(p.targetKind) || p.targetKind === 'micro-bomb'
        ? `${name(p.attackerId)}: ${bombText(p)}`
        : p.targetKind === 'ignite'
          ? `${name(p.attackerId)}: ${p.weaponName} ${p.hit ? 'hit' : 'missed'} ${p.hex.q},${p.hex.r}${rollComparison(p.roll, p.toHitNumber)}${lightingText(p)}`
          : `${name(p.attackerId)}: ${p.weaponName} ${p.hit ? 'hit' : 'missed'} ${p.flak ? `${name(p.flak.targetId)} over` : `the ${HEX_TARGET[p.targetKind]}`} ${p.hex.q},${p.hex.r}${hexShotEffect(p)}${p.toHitNumber ? rollComparison(p.roll, p.toHitNumber) : ''}`,
    'attackerId',
  ),
  [GameEventType.SpottingDeclared]: condition<ISpottingDeclaredPayload>(
    'Spotting',
    (p, name) => `Spotting ${name(p.targetId)} for indirect fire`,
  ),
  [GameEventType.AttackInvalid]: condition(
    'Attack not possible',
    undefined,
    'attackerId',
  ),
  [GameEventType.AmmoConsumed]: condition<IAmmoConsumedPayload>(
    'Ammo used',
    (p) =>
      isCoolantPodBin(p)
        ? 'Used a coolant pod'
        : `Used ${plural(p.roundsConsumed, 'round')} of ${p.weaponType} ammo`,
  ),
  [GameEventType.AMSInterception]: condition<
    IRedactedAMSInterceptionPayload & Partial<IAMSInterceptionPayload>
  >(
    'Anti-missile system fired',
    (p) =>
      p.incomingProjectiles === undefined
        ? `Shot down ${plural(p.projectilesIntercepted, 'missile')}`
        : p.resolution === 'attack-value'
          ? `Took ${p.projectilesIntercepted} of ${plural(p.incomingProjectiles, 'point')} of damage off the missiles`
          : `Shot down ${p.projectilesIntercepted} of ${plural(p.incomingProjectiles, 'missile')}`,
    'defenderId',
  ),
  [GameEventType.DesignatorMarkerApplied]:
    condition<IDesignatorMarkerAppliedPayload>(
      'Target marked',
      (p, name) =>
        p.marker === 'tag'
          ? `Designated ${name(p.targetId)} with TAG`
          : `Attached ${p.marker === 'narc' ? 'a Narc' : `an iNarc ${p.podType ?? 'homing'}`} pod to ${name(p.targetId)}${p.fromNextTurn ? ', working from next round' : ''}`,
      'attackerId',
    ),
  [GameEventType.WeaponJamChanged]: condition<IWeaponJamChangedPayload>(
    'Weapon jam',
    (p) =>
      p.targetNumber === undefined
        ? `${p.weaponName} ${p.jammed ? 'jammed' : 'held'} (rolled ${p.roll})`
        : `${p.jammed ? 'Failed to clear' : 'Cleared'} the jammed ${p.weaponName}${rollComparison(p.roll, p.targetNumber)}`,
  ),
  [GameEventType.HeatEffectApplied]: condition<IHeatEffectAppliedPayload>(
    'Heat effect',
    (p) => `${HEAT_EFFECTS[p.effect]} (heat ${p.heatLevel})`,
  ),
  [GameEventType.ShutdownCheck]: condition<IShutdownCheckPayload>(
    'Shutdown check',
    (p) =>
      `${p.shutdownOccurred ? 'Shut down' : 'Avoided shutdown'} at heat ${p.heatLevel}${p.automatic ? '' : rollComparison(p.roll, p.targetNumber)}`,
  ),
  [GameEventType.PilotWakeUpRolled]: condition<IPilotWakeUpRolledPayload>(
    'Pilot recovery',
    (p) =>
      `${p.crewRole ?? 'Pilot'} ${p.awake ? 'came to' : 'still unconscious'}${rollComparison(p.roll, p.targetNumber)}`,
  ),
  [GameEventType.ConsciousnessRolled]: condition<IConsciousnessRolledPayload>(
    'Consciousness roll',
    (p) =>
      `${p.crewRole ?? 'Pilot'} ${p.awake ? 'stayed conscious' : 'knocked unconscious'}${rollComparison(p.roll, p.targetNumber)}${p.edgeSupersededRoll === undefined ? '' : `, Edge replaced a ${p.edgeSupersededRoll}`}`,
  ),
  [GameEventType.StartupAttempt]: condition<IStartupAttemptPayload>(
    'Restart attempt',
    (p) =>
      `${p.success ? 'Restarted' : 'Failed to restart'}${rollComparison(p.roll, p.targetNumber)}`,
  ),
  [GameEventType.AmmoExplosion]: condition<IAmmoExplosionPayload>(
    'Ammo explosion',
    (p) =>
      `${p.weaponType ? p.weaponType + ' ammo' : 'Ammo'} exploded in ${humanLocation(p.location)}: ${p.damage} damage${p.reducedTo === undefined ? '' : `, capped at ${p.reducedTo}`}`,
  ),
  [GameEventType.LocationDestroyed]: condition<ILocationDestroyedPayload>(
    'Location destroyed',
    (p) =>
      `${humanLocation(p.location)} destroyed${p.cascadedTo ? `, taking ${humanLocation(p.cascadedTo)} with it` : ''}`,
  ),
  [GameEventType.LocationBreached]: condition<ILocationBreachedPayload>(
    'Hull breach',
    (p) =>
      `${humanLocation(p.location)} ${p.held ? 'held' : 'breached'}${p.roll === undefined ? '' : rollComparison(p.roll, p.target)}`,
  ),
  [GameEventType.TransferDamage]: condition<ITransferDamagePayload>(
    'Damage carried inward',
    (p) =>
      `${p.damage} damage carried from ${humanLocation(p.fromLocation)} to ${humanLocation(p.toLocation)}`,
  ),
  [GameEventType.TerrainChanged]: condition<ITerrainChangedPayload>(
    'Terrain changed',
    (p) => `${TERRAIN_CHANGE_TEXT[p.reason]} at ${p.hex.q},${p.hex.r}`,
  ),
  // Only a detonation, a field the viewer's side found, a known one that a
  // shell cleared and mines laid (with their strength) are told, as far as the
  // event is disclosed to the viewer. Anything else stays unspecific so the row
  // cannot give a hidden field away.
  [GameEventType.MinefieldChanged]: condition<IMinefieldChangedPayload>(
    'Minefield changed',
    (p) =>
      (p.operation === 'detonate' || p.reason === 'movement_detonation') &&
      p.hex
        ? `Minefield exploded at ${p.hex.q},${p.hex.r}`
        : isMinefieldFound(p) && p.hex
          ? `Active probe found a minefield at ${p.hex.q},${p.hex.r}`
          : clearedInTheOpen(p) && p.hex
            ? `Shell cleared the minefield at ${p.hex.q},${p.hex.r}`
            : p.reason === 'laid' && p.hex
              ? `Mines laid at ${p.hex.q},${p.hex.r}, strength ${p.minefield?.density}`
              : 'Minefield changed',
  ),
  [GameEventType.EmpMinefieldEffectApplied]:
    condition<IEmpMinefieldEffectAppliedPayload>(
      'EMP mine triggered',
      (p) =>
        `EMP mine: ${{ none: 'no effect', interference: 'systems disrupted', shutdown: 'shut down' }[p.effect]} (rolled ${p.modifiedRoll})`,
    ),
  [GameEventType.UnitShocked]: condition<IUnitShockedPayload>(
    'Shocked',
    (p) =>
      `${shockName(p)}: ${p.effect ? shockOutcome(p, ' for ', p.turns === 1 ? ' round' : ' rounds') : 'effect not known'}${rollComparison(p.roll + (p.modifier ?? 0))}`,
  ),
  [GameEventType.UnitStuck]: condition('Stuck in the terrain'),
  [GameEventType.AircraftCrashed]: condition<IAircraftCrashedPayload>(
    'Came down',
    crashText,
  ),
  [GameEventType.UnitStood]: condition<IUnitStoodPayload>('Stood up', (p) =>
    p.automaticSuccessReason
      ? 'Stood up (automatic)'
      : `Stood up${rollComparison(p.roll, p.targetNumber)}`,
  ),
  [GameEventType.GroundObjectPickedUp]: condition('Picked up an object'),
  [GameEventType.GroundObjectDropped]: condition('Dropped an object'),
  [GameEventType.RetreatTriggered]: condition<IRetreatTriggeredPayload>(
    'Withdrawing',
    withdrawingText,
  ),
  [GameEventType.WithdrawalDeclared]: condition<IWithdrawalDeclaredPayload>(
    'Withdrawing',
    withdrawingText,
  ),
  [GameEventType.ForcedWithdrawalTriggered]:
    condition<IForcedWithdrawalTriggeredPayload>(
      'Forced to withdraw',
      (p) => `Forced to withdraw (${words(p.reason)})`,
    ),
  [GameEventType.GmCorrectionApplied]: condition<IGmCorrectionAppliedPayload>(
    'GM correction',
    (p, unitName, sides, board) =>
      `${gmCorrectionText(p, unitName, sides, board)} (GM)`,
  ),
  [GameEventType.PlayerDeviceChanged]: condition<IPlayerDeviceChangedPayload>(
    `A player ${DEVICE_CHANGE_TEXT}`,
    ({ displayName }) => `${displayName || 'A player'} ${DEVICE_CHANGE_TEXT}`,
  ),
  [GameEventType.UnitControlChanged]: condition<IUnitControlChangedPayload>(
    'Command changed',
    (p) => COMMAND_CHANGED_BY[p.reason],
  ),
  [GameEventType.UnitRevealed]: condition<IUnitRevealedPayload>(
    'Revealed by the game master',
    (p, _unitName, sides) =>
      p.bySight
        ? FOUND[p.detail]
        : `${REVEALED[p.detail]}${p.toSide ? ` to ${turnSideLabel(p.toSide, sides)}` : ''}`,
  ),
  [GameEventType.UnitRetreated]: condition<IUnitRetreatedPayload>(
    'Left the battlefield',
    (p, name, _sides, board) => {
      const edge = edgeName(p.retreatEdge, board);
      return p.capturedBy === undefined
        ? `Left the battlefield by the ${edge} edge`
        : `Captured: carried off by ${name(p.capturedBy)} over the ${edge} edge`;
    },
  ),
  [GameEventType.UnitArrived]: condition<IUnitArrivedPayload>(
    'Reinforcement',
    () => 'Arrived as a reinforcement',
  ),
  [GameEventType.UnitBoarded]: condition<IUnitBoardedPayload>(
    'Got on a vehicle',
    (p, name) => `Got on ${name(p.carrierId)}`,
  ),
  [GameEventType.UnitGotOff]: condition<IUnitGotOffPayload>(
    'Got off a vehicle',
    (p, name) =>
      p.escapeRoll === undefined
        ? `Got off ${name(p.carrierId)}`
        : `Got out of the wreck of ${name(p.carrierId)} (rolled ${p.escapeRoll})`,
  ),
  [GameEventType.UnitWentBelow]: condition('Went into a tunnel'),
  [GameEventType.TunnelExitChosen]: condition<ITunnelExitChosenPayload>(
    'Tunnel exit',
    (p, name) =>
      `${name(p.unitId)} is to come up at ${p.exit.q},${p.exit.r} at the end of round ${p.due}`,
  ),
  [GameEventType.UnitCameUp]: condition<IUnitCameUpPayload>(
    'Came out of a tunnel',
    ({ position }) =>
      position
        ? `Came out of a tunnel at ${position.q},${position.r}`
        : 'Came out of a tunnel',
  ),
  [GameEventType.ArrivalHexChosen]: condition<IArrivalHexChosenPayload>(
    'Arrival hex',
    (p, name) =>
      p.hex
        ? `${name(p.unitId)} is to arrive at ${p.hex.q},${p.hex.r}`
        : p.taken
          ? `The hex chosen for ${name(p.unitId)} is not free. It arrives at the middle of its edge`
          : `${name(p.unitId)} is to arrive at the middle of its edge`,
  ),
  [GameEventType.UnitEjected]: condition<IUnitEjectedPayload>(
    'Pilot ejected',
    (p) =>
      `Pilot ejected${p.reason === 'automatic' ? ' automatically' : ''}${p.roll === undefined ? '' : rollComparison(p.roll, p.targetNumber)}`,
  ),
  [GameEventType.NeuralInterfaceStateChanged]:
    condition<INeuralInterfaceStateChangedPayload>(
      'Neural interface changed',
      (p) => `Neural interface ${p.active ? 'connected' : 'disconnected'}`,
    ),
  [GameEventType.MotiveDamaged]: condition<IMotiveDamagedPayload>(
    'Motive system hit',
    (p) =>
      p.severity === 'none'
        ? 'Motive system hit, no effect'
        : p.severity === 'immobilized'
          ? 'Motive system hit: immobilized'
          : `Motive system hit: ${p.severity} damage${p.mpPenalty > 0 ? `, -${p.mpPenalty} MP` : ''}`,
  ),
  [GameEventType.MotivePenaltyApplied]: condition<IMotivePenaltyAppliedPayload>(
    'Slowed',
    (p) => `Slowed from ${p.previousCruiseMP} to ${p.newCruiseMP} cruise MP`,
  ),
  [GameEventType.VehicleImmobilized]: condition<IVehicleImmobilizedPayload>(
    'Immobilized',
    (p) => `Immobilized (${IMMOBILIZED_BY[p.cause]})`,
  ),
  [GameEventType.TurretLocked]: condition<ITurretLockedPayload>(
    'Turret locked',
    (p) => `${p.secondary ? 'Second turret' : 'Turret'} locked in place`,
  ),
  [GameEventType.VehicleCrewStunned]: condition<IVehicleCrewStunnedPayload>(
    'Crew stunned',
    (p) => `Crew stunned for ${plural(p.phasesStunned, 'phase')}`,
  ),
  [GameEventType.VTOLCrashCheck]: condition<IVTOLCrashCheckPayload>(
    'Crashed',
    flightText,
  ),
  [GameEventType.TrooperKilled]: condition<ITrooperKilledPayload>(
    'Trooper killed',
    (p, name) =>
      `${name(p.unitId)} loses a trooper, ${p.survivingTroopers} left`,
  ),
  [GameEventType.SquadEliminated]: condition('Squad wiped out'),
  [GameEventType.SwarmAttached]: condition<ISwarmAttachedPayload>(
    'Swarm attack',
    (p, name) =>
      `Swarmed ${name(p.targetUnitId)}${rollComparison(p.rollTotal, p.targetNumber)}`,
  ),
  [GameEventType.SwarmDamage]: condition<ISwarmDamagePayload>(
    'Swarm damage',
    (p, name) =>
      `Swarm hit ${name(p.targetUnitId)}: ${p.damage} damage to ${humanLocation(p.locationLabel)}`,
  ),
  [GameEventType.SwarmDismounted]: condition<ISwarmDismountedPayload>(
    'Swarm ended',
    (p, name) =>
      `Off ${name(p.targetUnitId)} (${DISMOUNTED_BY[p.cause]})${p.dismountDamage > 0 ? `: ${p.dismountDamage} damage` : ''}`,
  ),
  [GameEventType.LegAttack]: condition<ILegAttackPayload>(
    'Leg attack',
    (p, name) =>
      p.success
        ? `Leg attack hit ${name(p.targetUnitId)}: ${p.damageToLeg} damage`
        : `Leg attack missed ${name(p.targetUnitId)}`,
  ),
  [GameEventType.LegAttackResolved]: condition<ILegAttackResolvedPayload>(
    'Leg attack',
    (p, name) =>
      p.hit
        ? `Leg attack hit ${name(p.targetUnitId)}: ${p.damage} damage to ${humanLocation(p.hitLocation)}`
        : `Leg attack missed ${name(p.targetUnitId)}`,
  ),
  [GameEventType.VibroClawAttackResolved]:
    condition<IVibroClawAttackResolvedPayload>(
      'Vibro-claw attack',
      (p, name) =>
        `Vibro-claws hit ${name(p.targetUnitId)}: ${p.damage} damage`,
    ),
  [GameEventType.MimeticBonus]: condition<
    Pick<IStealthBonusPayload, 'toHitBonus'>
  >(
    'Hidden by mimetic armor',
    (p) => `Mimetic armor: +${p.toHitBonus} to be hit`,
  ),
  [GameEventType.StealthBonus]: condition<IStealthBonusPayload>(
    'Hidden by stealth armor',
    (p) => `Stealth armor: +${p.toHitBonus} to be hit`,
  ),
  [GameEventType.ObjectiveCaptured]: condition<IObjectiveCapturedPayload>(
    'Objective captured',
    (p) => `${objectiveSide(p.capturingSide)} captured an objective`,
  ),
  [GameEventType.ObjectiveLost]: condition<IObjectiveLostPayload>(
    'Objective lost',
    (p) => `${objectiveSide(p.losingSide)} lost an objective`,
  ),
  [GameEventType.ObjectiveProgress]: condition<IObjectiveProgressPayload>(
    'Objective held',
    (p) =>
      p.controlSide === 'neutral'
        ? 'Nobody holds an objective'
        : p.holdTurnsRequired > 0
          ? `${objectiveSide(p.controlSide)} held an objective (${p.holdProgress} of ${plural(p.holdTurnsRequired, 'round')})`
          : `${objectiveSide(p.controlSide)} holds an objective`,
  ),
  [GameEventType.VictoryPointsScored]: condition<IVictoryPointsScoredPayload>(
    'Victory points',
    (p) =>
      `${objectiveSide(p.side)} scored ${plural(p.points, 'victory point')}`,
  ),
  [GameEventType.VictoryProposalChanged]:
    condition<IVictoryProposalChangedPayload>('Result proposal', (p) =>
      p.winner === null
        ? `${objectiveSide(p.by)} closed the proposed result`
        : p.winner === 'draw'
          ? `${objectiveSide(p.by)} proposed a draw`
          : `${objectiveSide(p.by)} proposed a ${objectiveSide(p.winner)} win`,
    ),
};

/** False for a sentence with a hole where a missing field belongs. */
export function isCompleteSentence(text: unknown): text is string {
  return (
    typeof text === 'string' &&
    text.trim() !== '' &&
    !/\b(undefined|null|NaN)\b|\[object/.test(text)
  );
}

export function formatCondition(
  event: IGameEvent,
  unitName: UnitName,
  sides: readonly GameSide[] = [],
  board?: IBoardSize,
): { readonly text: string; readonly unitId?: string } | undefined {
  const entry = CONDITIONS[event.type];
  if (!entry) return undefined;
  const payload = (event.payload ?? {}) as Record<string, unknown>;
  const actor = entry.actor && payload[entry.actor];
  let text: unknown;
  try {
    text = entry.text?.(event, unitName, sides, board);
  } catch {
    // A missing nested field; the label still says what happened.
  }
  return {
    text: isCompleteSentence(text) ? text : entry.label,
    unitId: typeof actor === 'string' ? actor : undefined,
  };
}
