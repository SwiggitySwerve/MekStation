/** Rows for the battle as a whole: turns, the map, objectives, the GM. */
import type {
  IEmpMinefieldEffectAppliedPayload,
  IUnitShockedPayload,
  IGameEndedPayload,
  IGameStartedPayload,
  IGroundObjectPickedUpPayload,
  IGroundObjectDroppedPayload,
  IGmCorrectionAppliedPayload,
  IInitiativeOrderSetPayload,
  IInitiativeRolledPayload,
  IMinefieldChangedPayload,
  IObjectiveCapturedPayload,
  IObjectiveLostPayload,
  IObjectiveProgressPayload,
  IPhaseChangedPayload,
  IRepresentedMinefieldState,
  ITerrainChangedPayload,
  ITurnEndedPayload,
  ITurnStartedPayload,
  IPlayerDeviceChangedPayload,
  IUnitControlChangedPayload,
  IUnitRevealedPayload,
  IVictoryPointsScoredPayload,
  IVictoryProposalChangedPayload,
} from '@/types/gameplay';

import { GameEventType, GameSide } from '@/types/gameplay';

import { minefieldChangeFor, minefieldFor } from '../hiddenMinefields';
import { BY, WEAPON } from './shownEvents.attack';
import {
  COMMAND_DICE,
  isRecord,
  partyRule,
  publicRule,
  unitRule,
  unitsInSight,
  UNIT,
  type Field,
  type ICut,
  type IRule,
} from './shownEvents.rule';

/** A field only that side reads. */
function ofSide(side: GameSide): (value: unknown, cut: ICut) => unknown {
  return (value, cut) => (cut.audience.audience === side ? value : undefined);
}

// The recording includes both pairs if either side has a bonus. An
// unmodified score needs only its public roll, regardless of the other side.
function ownScore(side: GameSide.Player | GameSide.Opponent): Field {
  const own = ofSide(side);
  return (value, cut) => {
    const { payload } = cut;
    if (
      payload[`${side}Modifier`] === 0 &&
      payload[`${side}Total`] === payload[`${side}Roll`]
    )
      return undefined;
    return own(value, cut);
  };
}

/**
 * Each side of several with its last roll. The rolls before it were ties and
 * give a modifier away, so they and the modifier are for the side itself.
 */
const sideRolls: Field = (value, cut) =>
  Array.isArray(value)
    ? value.filter(isRecord).map((roll) => {
        const { side, rolls } = roll;
        if (side === cut.audience.audience) return roll;
        return { side, rolls: Array.isArray(rolls) ? rolls.slice(-1) : [] };
      })
    : undefined;

/** A value that names a side, read only by that side. */
const ownSideName: Field = (value, cut) =>
  value === cut.audience.audience ? value : undefined;

const knownField = (field: unknown, { audience }: ICut) =>
  isRecord(field)
    ? minefieldFor(field as unknown as IRepresentedMinefieldState, audience)
    : undefined;

const knownFields = (value: unknown, cut: ICut) => {
  if (!isRecord(value)) return undefined;
  const known = Object.entries(value).flatMap(([key, field]) => {
    const shown = knownField(field, cut);
    return shown ? [[key, shown]] : [];
  });
  return known.length > 0 ? Object.fromEntries(known) : undefined;
};

const changeFor = ({ payload, audience }: ICut) =>
  minefieldChangeFor(payload as unknown as IMinefieldChangedPayload, audience);

/**
 * A change of one field is told as `minefieldChangeFor` says. Without any field
 * there is no telling whether it was hidden, so only the unit that acted on it
 * hears of that.
 */
const minefieldRule: IRule = {
  roles: { source: 'sourceUnitId' },
  when: (cut) => {
    const { operation, minefield, minefields } = cut.payload;
    if (operation === 'detect' || minefield !== undefined)
      return changeFor(cut) !== undefined;
    if (knownFields(minefields, cut) !== undefined) return true;
    return cut.reads('source', 'owner');
  },
  fields: {
    operation: (_value, cut) => changeFor(cut)?.operation,
    hex: 'open',
    minefield: (_value, cut) => changeFor(cut)?.minefield,
    minefields: knownFields,
    detectingSide: ownSideName,
    reason: 'open',
    // Names a recorded event, whose number this audience never saw.
    sourceEventId: () => undefined,
    sourceUnitId: 'contact',
    externalHeat: 'exact',
  } satisfies Record<keyof IMinefieldChangedPayload, Field>,
};

/** Wreckage says a unit died there, so it needs that unit in sight. */
const terrainRule: IRule = {
  roles: { source: 'sourceUnitId' },
  when: (cut) =>
    cut.payload.reason !== 'battlefield_wreckage' ||
    cut.reads('source', 'contact'),
  fields: {
    hex: 'open',
    terrain: 'open',
    elevation: 'open',
    previousTerrain: 'open',
    previousElevation: 'open',
    reason: 'open',
    sourceEventId: () => undefined,
    sourceUnitId: 'contact',
    optionalRule: 'open',
    windDirection: 'open',
  } satisfies Record<keyof ITerrainChangedPayload, Field>,
};

/**
 * How well a shock's effect has to be known: anybody sees a unit stop, who
 * knows the squad sees its trooper fall, and the rest is on its sheet.
 */
const shockDetail = (effect: unknown) =>
  effect === 'shutdown'
    ? 'contact'
    : effect === 'trooper-lost'
      ? 'identified'
      : 'exact';

const shockRule = partyRule({ target: 'unitId', attacker: 'sourceUnitId' }, {
  unitId: 'contact',
  sourceUnitId: BY,
  // It tells a 'Mech, a squad or a ProtoMech.
  source: WEAPON,
  roll: 'exact',
  modifier: 'exact',
  effect: (effect, cut) =>
    cut.reads('target', shockDetail(effect)) ? effect : undefined,
  turns: 'exact',
  penalty: 'exact',
  heat: 'exact',
  location: 'identified',
} satisfies Record<keyof IUnitShockedPayload, Field>);

type KeysOf<T> = T extends unknown ? keyof T : never;

/**
 * A correction of a unit needs the unit in sight where the correction leaves
 * it; the rest is public. A side that does not know the unit well enough for
 * the new value reads only that something was corrected.
 */
const gmCorrectionRule: IRule = {
  roles: { ...UNIT, attacker: 'attackerId' },
  when: (cut) => {
    const { family } = cut.payload;
    return (
      family === 'initiative' ||
      family === 'objective' ||
      cut.reads('unit', 'contact')
    );
  },
  leaves: ({ family }) => family === 'rescue',
  fields: {
    family: 'open',
    unitId: 'contact',
    heat: 'exact',
    position: 'contact',
    facing: 'contact',
    secondaryFacing: 'identified',
    location: 'exact',
    armor: 'exact',
    structure: 'exact',
    binId: 'exact',
    remainingRounds: 'exact',
    winner: 'open',
    firstMover: 'open',
    objectiveId: 'open',
    controlSide: 'open',
    holdProgress: 'open',
    attackerId: { attacker: 'contact' },
    // Names a recorded event, whose number this audience never saw.
    attackSequence: () => undefined,
    weaponId: { attacker: 'identified' },
    attackType: { attacker: 'contact' },
    hit: 'exact',
    damage: 'exact',
    groups: 'exact',
    was: 'exact',
    changes: 'exact',
    // Names a recorded event too.
    hitSequence: () => undefined,
    droppedRoll: 'exact',
    componentName: 'exact',
    componentDamage: 'exact',
    gear: 'exact',
    slots: 'exact',
  } satisfies Record<KeysOf<IGmCorrectionAppliedPayload>, Field>,
};

export const BATTLE_RULES = {
  // The view carries the opening.
  [GameEventType.GameCreated]: null,
  // Its result can name any unit, and the event does not say whose it is.
  [GameEventType.CommandResultPublished]: null,
  [GameEventType.GameStarted]: publicRule({
    firstSide: 'open',
  } satisfies Record<keyof IGameStartedPayload, Field>),
  [GameEventType.GroundObjectPickedUp]: unitRule({
    unitId: 'contact',
    objectId: 'contact',
    object: 'contact',
    from: 'contact',
    carryLocation: 'contact',
    capacityTonnage: 'exact',
    capacityMarginTonnage: 'exact',
  } satisfies Record<keyof IGroundObjectPickedUpPayload, Field>),
  [GameEventType.GroundObjectDropped]: unitRule({
    unitId: 'contact',
    objectId: 'contact',
    to: 'contact',
    reason: 'contact',
  } satisfies Record<keyof IGroundObjectDroppedPayload, Field>),
  [GameEventType.VictoryPointsScored]: publicRule({
    side: 'open',
    points: 'open',
    turn: 'open',
  } satisfies Record<keyof IVictoryPointsScoredPayload, Field>),
  [GameEventType.VictoryProposalChanged]: publicRule({
    by: 'open',
    winner: 'open',
  } satisfies Record<keyof IVictoryProposalChangedPayload, Field>),
  [GameEventType.GameEnded]: publicRule({
    winner: 'open',
    reason: 'open',
    turns: 'open',
  } satisfies Record<keyof IGameEndedPayload, Field>),
  [GameEventType.TurnStarted]: publicRule({
    _type: 'open',
    sweptINarcPods: unitsInSight,
  } satisfies Record<keyof ITurnStartedPayload, Field>),
  [GameEventType.TurnEnded]: publicRule({
    _type: 'open',
  } satisfies Record<keyof ITurnEndedPayload, Field>),
  [GameEventType.PhaseChanged]: publicRule({
    fromPhase: 'open',
    toPhase: 'open',
    sweptINarcPods: unitsInSight,
    // The view itself says whose turn it is.
    sittingOut: () => undefined,
  } satisfies Record<keyof IPhaseChangedPayload, Field>),
  [GameEventType.InitiativeRolled]: publicRule({
    playerRoll: 'open',
    opponentRoll: 'open',
    playerModifier: ownScore(GameSide.Player),
    opponentModifier: ownScore(GameSide.Opponent),
    // A total less its roll is the modifier.
    playerTotal: ownScore(GameSide.Player),
    opponentTotal: ownScore(GameSide.Opponent),
    tacticalGeniusRerollSide: ownSideName,
    tacticalGeniusSecondRerollSide: ownSideName,
    playerOriginalRoll: ofSide(GameSide.Player),
    opponentOriginalRoll: ofSide(GameSide.Opponent),
    winner: 'open',
    movesFirst: 'open',
    rolls: COMMAND_DICE,
    sideRolls,
  } satisfies Record<keyof IInitiativeRolledPayload, Field>),
  [GameEventType.InitiativeOrderSet]: publicRule({
    winner: 'open',
    firstMover: 'open',
    secondMover: 'open',
    order: 'open',
  } satisfies Record<keyof IInitiativeOrderSetPayload, Field>),
  [GameEventType.TerrainChanged]: terrainRule,
  [GameEventType.MinefieldChanged]: minefieldRule,
  [GameEventType.EmpMinefieldEffectApplied]: unitRule({
    unitId: 'contact',
    hex: 'contact',
    roll: 'exact',
    modifier: 'exact',
    modifiedRoll: 'exact',
    effect: 'exact',
    durationTurns: 'exact',
    source: 'contact',
  } satisfies Record<keyof IEmpMinefieldEffectAppliedPayload, Field>),
  [GameEventType.UnitShocked]: shockRule,
  [GameEventType.ObjectiveCaptured]: publicRule({
    objectiveId: 'open',
    hexKey: 'open',
    capturingSide: 'open',
    turn: 'open',
  } satisfies Record<keyof IObjectiveCapturedPayload, Field>),
  [GameEventType.ObjectiveLost]: publicRule({
    objectiveId: 'open',
    hexKey: 'open',
    losingSide: 'open',
    turn: 'open',
  } satisfies Record<keyof IObjectiveLostPayload, Field>),
  [GameEventType.ObjectiveProgress]: publicRule({
    objectiveId: 'open',
    hexKey: 'open',
    controlSide: 'open',
    holdProgress: 'open',
    holdTurnsRequired: 'open',
    turn: 'open',
  } satisfies Record<keyof IObjectiveProgressPayload, Field>),
  // It rises when an enemy is lost, seen or not.
  [GameEventType.MoraleShifted]: null,
  [GameEventType.PlayerDeviceChanged]: publicRule({
    displayName: 'open',
  } satisfies Record<keyof IPlayerDeviceChangedPayload, Field>),
  // Who plays for whom is agreed in the open; which units and how many is not.
  [GameEventType.UnitControlChanged]: {
    roles: UNIT,
    when: (cut) => cut.payload.toAll === true || cut.reads('unit', 'owner'),
    fields: {
      unitId: 'owner',
      ownerPlayerId: 'open',
      controllerPlayerId: 'open',
      reason: 'open',
      toAll: () => undefined,
    } satisfies Record<keyof IUnitControlChangedPayload, Field>,
  } satisfies IRule,
  // The game master speaks to the side that learns of the unit. Its owner
  // reads of it after the battle, and so do the watchers.
  [GameEventType.UnitRevealed]: {
    roles: UNIT,
    when: ({ audience, payload }: ICut): boolean =>
      audience.audience !== 'watcher' &&
      typeof payload.unitId === 'string' &&
      !audience.owns(payload.unitId) &&
      (payload.toSide ?? audience.audience) === audience.audience,
    fields: {
      unitId: 'open',
      detail: 'open',
      toSide: 'open',
      bySight: 'open',
    } satisfies Record<keyof IUnitRevealedPayload, Field>,
  },
  [GameEventType.GmCorrectionApplied]: gmCorrectionRule,
};
