/**
 * Rows for attacks. A declaration is the attacker's plan, told only with the
 * attacker in sight. A result is told with either party in sight, and each
 * fact goes with the party it would identify or locate.
 */
import type {
  IAMSInterceptionPayload,
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IAttackResolvedPayload,
  IAttacksRevealedPayload,
  IDamageAppliedPayload,
  IDesignatorMarkerAppliedPayload,
  IIndirectFireForwardObserverPayload,
  IIndirectFireNarcOverridePayload,
  IIndirectFireSpotterLostPayload,
  IIndirectFireSpotterSelectedPayload,
  ILegAttackPayload,
  ILegAttackResolvedPayload,
  IMimeticBonusPayload,
  IPhysicalAttackDeclaredPayload,
  IPhysicalAttackResolvedPayload,
  IStealthBonusPayload,
  ISwarmAttachedPayload,
  ISwarmDamagePayload,
  ISwarmDismountedPayload,
  IVibroClawAttackResolvedPayload,
  IWeaponAttackData,
} from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';

import { tellsTeam, UNTOLD_TEAM } from './marks';
import { displacements } from './shownEvents.movement';
import { FALL_ON_UNIT } from './shownEvents.nested';
import {
  type ICut,
  COMMAND_DICE,
  each,
  isRecord,
  orderRule,
  partyRule,
  publicRule,
  subjectRule,
  type Field,
  type Gate,
  type IRule,
} from './shownEvents.rule';

export const SHOOTER = { attacker: 'attackerId' } as const;
const PARTIES = { attacker: 'attackerId', target: 'targetId' } as const;
const SQUAD = { attacker: 'unitId', target: 'targetUnitId' } as const;

// Facts of the attacker, by how much of it they give away.
export const BY: Gate = { attacker: 'contact' };
export const WEAPON: Gate = { attacker: 'identified' };
export const SHEET: Gate = { attacker: 'exact' };
// Facts of the target.
const ON: Gate = { target: 'contact' };
const ON_SHEET: Gate = { target: 'exact' };
/** The side a mark is from: also known by seeing who set it. */
const markingTeam: Field = (team, { audience: { audience, sides }, reads }) =>
  reads('attacker', 'contact') || tellsTeam(team, audience, sides)
    ? team
    : undefined;
/** The pod taken off, without the side it is from if that is another one. */
const brushedPod: Field = (pod, { audience: { audience, sides }, reads }) => {
  if (!isRecord(pod) || !reads('target', 'exact')) return undefined;
  return tellsTeam(pod.teamId, audience, sides)
    ? pod
    : { ...pod, teamId: UNTOLD_TEAM };
};
// Facts that lie between the two, and so locate one from the other.
const BETWEEN: Gate = { attacker: 'contact', target: 'contact' };
const NUMBER: Gate = { attacker: 'identified', target: 'contact' };
const WORKING: Gate = { attacker: 'exact', target: 'contact' };

const nemesisShot: IRule = partyRule({ shot: 'targetId' }, {
  targetId: { shot: 'contact' },
  toHitNumber: { attacker: 'identified', shot: 'contact' },
  modifiers: { attacker: 'exact', shot: 'contact' },
} satisfies Record<
  keyof NonNullable<IWeaponAttackData['nemesisShots']>[number],
  Field
>);

/**
 * The guns of a declaration. `number` and `working` gate the to-hit figures,
 * which locate a target unit; a shot at a hex has none to locate.
 */
export function weaponRows(number: Gate, working: Gate): Field {
  return each(
    publicRule({
      calledShotDirection: WEAPON,
      guidance: WEAPON,
      mode: WEAPON,
      onlyLegs: number,
      aimedLocation: number,
      weaponId: WEAPON,
      weaponName: WEAPON,
      landsTurn: WEAPON,
      homing: WEAPON,
      round: WEAPON,
      // The mark it waits for is the shooter's plan.
      homingTargetId: { attacker: 'owner' },
      // Whom it bursts at is shown with the burst.
      flakTargetId: { attacker: 'owner' },
      damage: WEAPON,
      attackValues: WEAPON,
      heat: SHEET,
      shortRange: WEAPON,
      mediumRange: WEAPON,
      toHitNumber: number,
      modifiers: working,
      nemesisShots: each(nemesisShot),
    } satisfies Record<keyof IWeaponAttackData, Field>),
  );
}

/** The defender of a domino effect answered; its owner and the attacker see. */
const stepOut: Field = (value, cut) =>
  isRecord(value) &&
  cut.knows(value.blockerUnitId) &&
  (cut.reads('attacker', 'owner') || cut.knows(value.blockerUnitId, 'owner'))
    ? value
    : undefined;

/** The listed units that are own or in sight; an empty list is kept. */
const shownAttackers = (cut: ICut): unknown[] | undefined => {
  const { unitIds } = cut.payload;
  return Array.isArray(unitIds)
    ? unitIds.filter((id) => cut.knows(id))
    : undefined;
};

const attackResolved = partyRule(PARTIES, {
  attackerId: BY,
  targetId: ON,
  weaponId: WEAPON,
  roll: 'open',
  toHitNumber: NUMBER,
  hit: 'open',
  location: ON,
  damage: ON,
  targetHeat: ON_SHEET,
  heat: SHEET,
  shotsFired: WEAPON,
  // The side of the target that was hit.
  attackerArc: ON,
  ammoBinId: SHEET,
  visualCategory: WEAPON,
  visualSubtype: WEAPON,
  projectileCount: WEAPON,
  hitGroups: ON,
  rolls: COMMAND_DICE,
  edgeReroll: ON_SHEET,
  edgeSuperseded: ON_SHEET,
  edgeTrigger: ON_SHEET,
  edgePointsRemaining: ON_SHEET,
  edgeSupersededLocation: ON_SHEET,
  edgeSupersededRoll: ON_SHEET,
} satisfies Record<keyof IAttackResolvedPayload, Field>);

const damageApplied = partyRule(
  { target: 'unitId', attacker: 'sourceUnitId' },
  {
    aerospaceState: { target: 'owner' },
    aerospaceEvents: { target: 'owner' },
    unitId: ON,
    location: ON,
    damage: ON,
    phaseDamage: ON_SHEET,
    cowlDamage: ON_SHEET,
    shieldAbsorbed: ON_SHEET,
    armorRemaining: ON_SHEET,
    structureRemaining: ON_SHEET,
    locationDestroyed: ON,
    mountJamRoll: ON_SHEET,
    criticals: ON_SHEET,
    sourceUnitId: BY,
    attackId: BETWEEN,
    edgeTrigger: ON_SHEET,
    edgePointsRemaining: ON_SHEET,
    edgeSupersededLocation: ON_SHEET,
  } satisfies Record<keyof IDamageAppliedPayload, Field>,
);

const interception = partyRule(
  { target: 'defenderId', hit: 'targetId', attacker: 'attackerId' },
  {
    defenderId: ON,
    targetId: { hit: 'contact' },
    attackerId: BY,
    incomingWeaponId: WEAPON,
    amsWeaponId: { target: 'identified' },
    resolution: WEAPON,
    incomingProjectiles: WEAPON,
    projectilesIntercepted: ON,
    projectilesRemaining: WEAPON,
    ammoConsumed: ON,
    roll: ON,
    clusterRoll: WEAPON,
    clusterModifier: WEAPON,
    modifiedClusterRoll: WEAPON,
    heat: ON_SHEET,
    ammoBinId: ON_SHEET,
    ammoRemaining: ON_SHEET,
  } satisfies Record<keyof IAMSInterceptionPayload, Field>,
);

/** An indirect shot is the attacker's: nothing without it in sight. */
function indirectRule(fields: IRule['fields'], step: 'contact' | 'exact') {
  return subjectRule({ ...SHOOTER, spotter: 'spotterId' }, step, fields);
}

const SPOTTED: Gate = { attacker: 'contact', spotter: 'contact' };

const indirectFields = {
  attackerId: BY,
  spotterId: { spotter: 'contact' },
  weaponId: WEAPON,
  ammoId: SHEET,
  targetHex: BY,
  toHitPenalty: { attacker: 'identified', spotter: 'contact' },
  basis: WEAPON,
  spotterAttackedThisTurn: SPOTTED,
} satisfies Record<keyof IIndirectFireSpotterSelectedPayload, Field>;

/** A bonus the target's equipment gives against this attacker. */
const bonusFields = {
  unitId: { target: 'contact' },
  attackerId: BY,
  toHitBonus: { target: 'exact', attacker: 'exact' },
} satisfies Record<keyof IMimeticBonusPayload, Field>;

function bonusRule(fields: IRule['fields']): IRule {
  return {
    roles: { target: 'unitId', attacker: 'attackerId' },
    when: (cut) =>
      cut.reads('target', 'contact') && cut.reads('attacker', 'contact'),
    fields,
  };
}

export const ATTACK_RULES = {
  [GameEventType.AttackDeclared]: subjectRule(PARTIES, 'contact', {
    attackerId: BY,
    targetId: ON,
    weapons: WEAPON,
    weaponModes: WEAPON,
    selectedAMSWeaponIds: { attacker: 'identified', target: 'exact' },
    selectedAMSWeaponMounts: { attacker: 'identified', target: 'exact' },
    weaponAttacks: weaponRows(NUMBER, WORKING),
    aimedLocation: NUMBER,
    toHitNumber: NUMBER,
    modifiers: WORKING,
    range: BETWEEN,
    firingArc: ON,
    strafing: BY,
  } satisfies Record<keyof IAttackDeclaredPayload, Field>),
  [GameEventType.AttacksRevealed]: publicRule({
    unitIds: (_value, cut) => shownAttackers(cut),
    // The units listed, not the attacks: more would tell of units left out.
    attackCount: (_value, cut) => shownAttackers(cut)?.length,
  } satisfies Record<keyof IAttacksRevealedPayload, Field>),
  [GameEventType.AttackResolved]: attackResolved,
  [GameEventType.DamageApplied]: damageApplied,
  [GameEventType.AttackInvalid]: orderRule(
    {
      attackerId: BY,
      targetId: ON,
      weaponId: WEAPON,
      // Range, arc and sight reasons place the target.
      reason: ON,
      details: ON,
    } satisfies Record<keyof IAttackInvalidPayload, Field>,
    PARTIES,
  ),
  [GameEventType.IndirectFireSpotterSelected]: indirectRule(
    indirectFields,
    'contact',
  ),
  [GameEventType.IndirectFireSpotterLost]: indirectRule(
    {
      ...indirectFields,
      reason: { attacker: 'exact', spotter: 'exact' },
    } satisfies Record<keyof IIndirectFireSpotterLostPayload, Field>,
    'contact',
  ),
  // The event's kind alone gives away the spotter's ability.
  [GameEventType.IndirectFireForwardObserver]: indirectRule(
    {
      ...indirectFields,
      penaltyCancelled: { attacker: 'exact', spotter: 'exact' },
    } satisfies Record<keyof IIndirectFireForwardObserverPayload, Field>,
    'exact',
  ),
  [GameEventType.IndirectFireNarcOverride]: indirectRule(
    {
      ...indirectFields,
      // There is never a spotter here, so nothing hangs on one.
      spotterId: (value) => (value === null ? value : undefined),
      toHitPenalty: WEAPON,
      spotterAttackedThisTurn: BY,
    } satisfies Record<keyof IIndirectFireNarcOverridePayload, Field>,
    'contact',
  ),
  [GameEventType.PhysicalAttackDeclared]: subjectRule(PARTIES, 'contact', {
    attackerId: BY,
    targetId: ON,
    attackType: BY,
    toHitNumber: NUMBER,
    limb: BY,
    hitTable: ON,
    twoHandedZweihander: SHEET,
    selectedINarcPod: brushedPod,
    blockerStepOutDecision: stepOut,
  } satisfies Record<keyof IPhysicalAttackDeclaredPayload, Field>),
  [GameEventType.PhysicalAttackResolved]: partyRule(PARTIES, {
    attackerId: BY,
    targetId: ON,
    attackType: BY,
    roll: 'open',
    toHitNumber: NUMBER,
    hit: 'open',
    damage: ON,
    location: ON,
    clusters: ON,
    displacements,
    fallsOnUnits: each(FALL_ON_UNIT),
    automaticHit: BETWEEN,
    automaticHitReason: WORKING,
    selectedINarcPod: brushedPod,
    rolls: COMMAND_DICE,
    chainWhipGrapple: BETWEEN,
    foundClub: BY,
    clubLost: BY,
  } satisfies Record<keyof IPhysicalAttackResolvedPayload, Field>),
  [GameEventType.AMSInterception]: interception,
  [GameEventType.DesignatorMarkerApplied]: partyRule(PARTIES, {
    attackerId: BY,
    targetId: ON,
    weaponId: WEAPON,
    marker: ON,
    podType: ON,
    persistent: 'open',
    turn: 'open',
    location: ON,
    teamId: markingTeam,
    fromNextTurn: 'open',
  } satisfies Record<keyof IDesignatorMarkerAppliedPayload, Field>),
  [GameEventType.SwarmAttached]: partyRule(SQUAD, {
    unitId: BY,
    targetUnitId: ON,
    rollTotal: WORKING,
    targetNumber: WORKING,
  } satisfies Record<keyof ISwarmAttachedPayload, Field>),
  [GameEventType.SwarmDamage]: partyRule(SQUAD, {
    unitId: BY,
    targetUnitId: ON,
    damage: ON,
    locationLabel: ON,
  } satisfies Record<keyof ISwarmDamagePayload, Field>),
  [GameEventType.SwarmDismounted]: partyRule(SQUAD, {
    unitId: BY,
    targetUnitId: ON,
    // Can say that one of the two was destroyed.
    cause: BETWEEN,
    dismountDamage: BETWEEN,
  } satisfies Record<keyof ISwarmDismountedPayload, Field>),
  [GameEventType.LegAttack]: partyRule(SQUAD, {
    unitId: BY,
    targetUnitId: ON,
    success: 'open',
    damageToLeg: ON,
    selfDamage: SHEET,
    survivingTroopers: SHEET,
  } satisfies Record<keyof ILegAttackPayload, Field>),
  [GameEventType.LegAttackResolved]: partyRule(SQUAD, {
    unitId: BY,
    targetUnitId: ON,
    hit: 'open',
    damage: ON,
    hitLocation: ON,
    critModifier: SHEET,
    survivingTroopers: SHEET,
  } satisfies Record<keyof ILegAttackResolvedPayload, Field>),
  [GameEventType.VibroClawAttackResolved]: partyRule(SQUAD, {
    unitId: BY,
    targetUnitId: ON,
    damage: ON,
    missileHits: SHEET,
    vibroClawCount: SHEET,
    survivingTroopers: SHEET,
  } satisfies Record<keyof IVibroClawAttackResolvedPayload, Field>),
  [GameEventType.MimeticBonus]: bonusRule(bonusFields),
  [GameEventType.StealthBonus]: bonusRule({
    ...bonusFields,
    source: { target: 'exact', attacker: 'exact' },
  } satisfies Record<keyof IStealthBonusPayload, Field>),
};
