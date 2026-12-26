/** Battle armor attacks the legs of a 'Mech in its own hex. */
import type { IGameEvent, IUnitGameState } from '@/types/gameplay';

import { buildMovementGrid } from '@/lib/battle-session/planning/movementRange';
import { acceptAttributedReplayEvent } from '@/lib/events/replay/ReplayEventAcceptance';
import { bindLegacyJsonImage } from '@/lib/events/replay/ReplayLegacySourceAdapters';
import { SeededRandom } from '@/simulation/core';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
} from '@/types/gameplay';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';
import { prepareEventForSerialization } from '@/utils/gameplay/gameEvents/serialization';
import { legAttackCriticalModifier } from '@/utils/gameplay/gameSessionPhysicalDamageEvents';
import { deriveState } from '@/utils/gameplay/gameState';
import { deriveReachableHexes } from '@/utils/gameplay/movement/reachable';
import {
  calculatePhysicalDamage,
  calculatePhysicalToHit,
  physicalAttackTypeLabel,
  type IPhysicalAttackInput,
} from '@/utils/gameplay/physicalAttacks';
import {
  standingLeg,
  type ILegAttackFacts,
} from '@/utils/gameplay/physicalAttacks/legAttack';

import { chooseAntiMekOrder } from '../aiLegAttack';
import { createMinimalGrid } from '../GameEngine.helpers';
import { InteractiveSession } from '../InteractiveSession';
import {
  adapted,
  catalogBattle,
  pilot,
  type ICatalogBattle,
} from './catalogBattle';

const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const BOOSTED = 'battlearmor/Sylph Battle Armor XR(Sqd4)';
const BAKA = 'battlearmor/IS Standard Battle Armor (Baka) [LRR](Sqd5)';

const facts: ILegAttackFacts = {
  squadSize: 5,
  activeTroopers: 5,
  vibroClaws: 0,
  myomerBooster: false,
  burdened: false,
  jumpedOnBooster: false,
  swarming: false,
  targetHasTracks: false,
  targetQuirks: [],
  targetDestroyedLocations: [],
};
const attack = (
  squad: Partial<ILegAttackFacts> = {},
  rest: Partial<IPhysicalAttackInput> = {},
): IPhysicalAttackInput => ({
  attackType: 'leg-attack',
  attackerTonnage: 5,
  pilotingSkill: 5,
  componentDamage: DEFAULT_COMPONENT_DAMAGE,
  targetUnitType: 'BattleMech',
  targetDistance: 0,
  legAttack: { ...facts, ...squad },
  ...rest,
});

it.each<[number, Partial<ILegAttackFacts>, Partial<IPhysicalAttackInput>]>([
  [5, {}, {}],
  [7, { activeTroopers: 3 }, {}],
  [10, { activeTroopers: 2 }, {}],
  [12, { activeTroopers: 1 }, {}],
  [3, { targetHasTracks: true }, {}],
  [4, {}, { targetUnitType: 'IndustrialMech' }],
  [6, { targetQuirks: ['pro_actuator'] }, {}],
  [4, { targetQuirks: ['exp_actuator'] }, {}],
  // The target's movement counts, the squad's own does not.
  [7, {}, { targetMovementModifier: 2, attackerMovementModifier: 3 }],
  [-1, {}, { targetProne: true, targetImmobile: true }],
])('needs %i with %j and %j', (needed, squad, rest) => {
  expect(calculatePhysicalToHit(attack(squad, rest)).finalToHit).toBe(needed);
});

it.each<[string, Partial<ILegAttackFacts>, Partial<IPhysicalAttackInput>]>([
  ['TargetNotSameHex', {}, { targetDistance: 1 }],
  ['TargetNotMek', {}, { targetUnitType: 'Vehicle' }],
  ['AttackerNotSquad', {}, { legAttack: undefined }],
  ['SquadFiredThisTurn', {}, { weaponsFiredFromArm: ['laser'] }],
  ['SquadFlying', { motion: 'vtol' }, {}],
  ['TargetNotInWater', { motion: 'umu' }, {}],
  ['SquadCannotClimb', { cannotClimb: true }, {}],
  ['SquadBurdened', { burdened: true }, {}],
  ['SquadJumpedOnBooster', { jumpedOnBooster: true }, {}],
  ['SquadSwarming', { swarming: true }, {}],
])('is refused as %s', (reason, squad, rest) => {
  expect(
    calculatePhysicalToHit(attack(squad, rest)).restrictionReasonCode,
  ).toBe(reason);
});

it('a swimming squad attacks legs in water', () => {
  expect(
    calculatePhysicalToHit(attack({ motion: 'umu' }, { targetWaterDepth: 1 }))
      .allowed,
  ).toBe(true);
});

it('does 4 points, a point a claw, and 2 a trooper with boosters', () => {
  const damage = (squad: Partial<ILegAttackFacts>, abilities: string[] = []) =>
    calculatePhysicalDamage(attack(squad, { pilotAbilities: abilities }))
      .targetDamage;
  expect(damage({})).toBe(4);
  expect(damage({ vibroClaws: 2 })).toBe(6);
  // The boosters count the whole squad, with its dead.
  expect(damage({ myomerBooster: true, activeTroopers: 1 })).toBe(14);
  expect(damage({}, ['tsm_implant'])).toBe(9);
});

it('is named in the log', () => {
  expect(physicalAttackTypeLabel('leg-attack')).toBe('Leg Attack');
});

it('takes 2 off the critical roll against a hardened leg', () => {
  // MegaMek 48fcb2f64 LegAttackHandler.java:152-155.
  const target = {
    armorTypeByLocation: { left_leg: 'Hardened' },
  } as unknown as IUnitGameState;
  expect(legAttackCriticalModifier(undefined, target, 'left_leg')).toBe(-2);
});

it('hits the other leg when one is gone', () => {
  expect(standingLeg('right_leg', ['right_leg'])).toBe('left_leg');
  expect(standingLeg('left_leg', ['left_leg'])).toBe('right_leg');
  expect(standingLeg('left_leg', ['right_leg'])).toBe('left_leg');
});

const state = ({ session }: ICatalogBattle) =>
  session.getSession().currentState;

/** The battle's events read back as a saved log and folded again. */
function expectReloads({ session }: ICatalogBattle): void {
  const { id, events, currentState } = session.getSession();
  const stored = events.map(
    (event) =>
      JSON.parse(
        JSON.stringify(prepareEventForSerialization(event)),
      ) as IGameEvent,
  );
  expect(deriveState(id, stored)).toEqual(currentState);
  for (const event of stored) {
    expect(() =>
      acceptAttributedReplayEvent(
        bindLegacyJsonImage('match-log-idb', 2, event),
        'match-log-idb',
      ),
    ).not.toThrow();
  }
}

it('a player orders it, the leg is hit and rolls for a critical', () => {
  const battle = catalogBattle(SQUAD, 0);
  const { session } = battle;
  expect(state(battle).phase).toBe(GamePhase.WeaponAttack);
  const from = session.getSession().events.length;
  session.applyPhysicalAttack('attacker', 'target', 'leg-attack');
  const leg = state(battle).units.target.armor.right_leg;
  // To hit 12, the right leg, and 10 on the critical table: two slots.
  // Each die is the first of a pair.
  battle.load([6, 6, 1, 5, 5].flatMap((die) => [die, 3]));
  session.advancePhase();
  const events = session.getSession().events.slice(from);
  const resolved = events.find(
    ({ type }) => type === GameEventType.PhysicalAttackResolved,
  )?.payload;
  expect(resolved).toMatchObject({
    attackType: 'leg-attack',
    roll: 12,
    hit: true,
    damage: 4,
    location: 'right_leg',
  });
  // The first damage is the attack's; the hit leg then makes the target fall.
  expect(
    events.find(({ type }) => type === GameEventType.DamageApplied)?.payload,
  ).toMatchObject({ location: 'right_leg', armorRemaining: leg - 4 });
  // The whole attack belongs to the weapon phase, and so does the fall.
  const phases = events
    .filter(({ type }) =>
      [
        GameEventType.PhysicalAttackDeclared,
        GameEventType.PhysicalAttackResolved,
        GameEventType.DamageApplied,
      ].includes(type),
    )
    .map(({ phase }) => phase);
  expect(phases.length).toBeGreaterThanOrEqual(3);
  expect(new Set(phases)).toEqual(new Set([GamePhase.WeaponAttack]));
  expect(
    events.filter(({ type }) => type === GameEventType.CriticalHitResolved)
      .length,
  ).toBeGreaterThan(0);
  expectReloads(battle);
});

// ComputeToHitIsImpossible.java:1744-1779.
it('is no order of the melee phase', () => {
  const battle = catalogBattle(SQUAD, 0);
  battle.session.advancePhase();
  expect(state(battle).phase).toBe(GamePhase.PhysicalAttack);
  battle.session.applyPhysicalAttack('attacker', 'target', 'leg-attack');
  expect(
    battle.session
      .getSession()
      .events.some(({ type }) => type === GameEventType.PhysicalAttackDeclared),
  ).toBe(false);
});

it('is the only attack: the squad cannot fire as well', () => {
  const battle = catalogBattle(SQUAD, 0);
  const [{ id }] = battle.attacker.weapons ?? [];
  battle.session.applyPhysicalAttack('attacker', 'target', 'leg-attack');
  battle.session.applyAttack('attacker', 'target', [id]);
  expect(
    battle.session
      .getSession()
      .events.some(({ type }) => type === GameEventType.AttackDeclared),
  ).toBe(false);
});

it('a squad that fired has no leg attack left', () => {
  const battle = catalogBattle(SQUAD, 0);
  const [{ id }] = battle.attacker.weapons ?? [];
  battle.fire([id], [6, 6]);
  battle.session.applyPhysicalAttack('attacker', 'target', 'leg-attack');
  expect(
    battle.session
      .getSession()
      .events.some(({ type }) => type === GameEventType.PhysicalAttackDeclared),
  ).toBe(false);
});

it.each([
  [BOOSTED, true],
  // Five troopers' lasers do more than four points on a leg.
  [SQUAD, false],
])("the computer's %s attacks the legs: %s", (squad, attacks) => {
  const battle = catalogBattle(squad, 0);
  const { session } = battle;
  session.runAITurn(GameSide.Player);
  const orders = session
    .getSession()
    .events.filter(
      ({ type, actorId }) =>
        actorId === 'attacker' &&
        (type === GameEventType.AttackDeclared ||
          type === GameEventType.PhysicalAttackDeclared),
    )
    .map(({ type }) => type);
  expect(new Set(orders)).toEqual(
    new Set([
      attacks
        ? GameEventType.PhysicalAttackDeclared
        : GameEventType.AttackDeclared,
    ]),
  );
});

it.each([
  'Fenrir II Assault Battle Armor (Med. Laser)(Sqd5)',
  // A medium suit with armored gloves only.
  'Angerona Scout Suit (Recon)(Sqd4)',
])('%s cannot attack legs, nor after a reload', (name) => {
  const battle = catalogBattle(`battlearmor/${name}`, 0);
  battle.session.applyPhysicalAttack('attacker', 'target', 'leg-attack');
  expect(
    battle.session
      .getSession()
      .events.some(({ type }) => type === GameEventType.PhysicalAttackDeclared),
  ).toBe(false);
  // The refused order does not cost the squad its turn.
  expect(state(battle).units.attacker.lockState).toBe(LockState.Pending);
  expectReloads(battle);
});

// Its body launchers are one-shots (BattleArmor.java:954-981).
it('a Baka squad attacks legs only once its one-shot launchers are fired', () => {
  const battle = catalogBattle(BAKA, 0);
  const { session, attacker } = battle;
  const legOrders = () =>
    session
      .getSession()
      .events.filter(
        ({ type }) => type === GameEventType.PhysicalAttackDeclared,
      ).length;
  const launchers = (attacker.weapons ?? [])
    .filter(({ name }) => name.includes('SRM'))
    .map(({ id }) => id);
  expect(launchers).toHaveLength(2);
  session.applyPhysicalAttack('attacker', 'target', 'leg-attack');
  expect(legOrders()).toBe(0);
  battle.nextWeaponPhase();
  battle.fire(launchers, [6, 6]);
  battle.nextWeaponPhase();
  session.applyPhysicalAttack('attacker', 'target', 'leg-attack');
  expect(legOrders()).toBe(1);
  expectReloads(battle);
});

it.each([{}, { isRetreating: true }, { isWithdrawing: true }])(
  'a computer squad that is %j goes for the legs when it fights',
  (leaving) => {
    // Whether one on its way out fights at all is `aiHoldFire.ts`'s to say.
    const { attacker, target } = state(catalogBattle(BOOSTED, 0)).units;
    expect(
      chooseAntiMekOrder({
        unit: { ...attacker, ...leaving },
        enemies: [target],
        attack: null,
        weapons: [],
        gunnery: 4,
        piloting: 5,
      }),
    ).toEqual({ targetId: 'target', attackType: 'leg-attack' });
  },
);

// Quick Game and encounters play one unit at a time, unlike `catalogBattle`.
it.each([
  ['walks', MovementType.Walk, 1],
  ['jumps', MovementType.Jump, -1],
])(
  "a squad %s into a 'Mech's hex and damages its leg",
  (_name, mode, targetRow) => {
    const queue: number[] = [];
    const session = new InteractiveSession(
      20,
      0,
      new SeededRandom(7),
      createMinimalGrid(20),
      [adapted(SQUAD, GameSide.Player, 'attacker')],
      [adapted(ATLAS, GameSide.Opponent, 'target')],
      [pilot('attacker', GameSide.Player), pilot('target', GameSide.Opponent)],
      {},
      () => queue.shift() ?? 3,
      [],
      ['elimination'],
      7,
      undefined,
      undefined,
      { sequencedTurns: true },
    );
    const now = () => session.getSession().currentState;
    /** Every unit acts or passes, then the phase ends. */
    const play = (act: (id: string) => void = () => {}): void => {
      if (now().phase === GamePhase.Initiative) {
        queue.push(6, 6, 1, 1);
        session.advancePhase();
        session.advancePhase(GameSide.Opponent);
        return;
      }
      for (let id = session.getActiveUnitId(); id; ) {
        act(id);
        if (session.getActiveUnitId() === id) session.passActivation(id);
        id = session.getActiveUnitId();
      }
      session.advancePhase();
    };
    const moveTo = (rows: Readonly<Record<string, [number, MovementType]>>) => {
      while (now().phase !== GamePhase.Movement) play();
      play((id) => {
        const unit = now().units[id];
        const [r, type] = rows[id];
        const to = { q: unit.position.q, r };
        const capability = session.getMovementCapability(id);
        const grid = buildMovementGrid(
          session,
          session.getSession(),
          unit,
          unit.side,
        );
        if (!capability || !grid) throw new Error('No movement for ' + id);
        // The hexes the map offers must hold the one that is ordered.
        expect(
          deriveReachableHexes(unit, type, grid, capability).some(
            ({ hex, reachable }) => reachable && hex.q === to.q && hex.r === r,
          ),
        ).toBe(true);
        session.applyMovement(id, to, unit.facing, type);
        expect(now().units[id].position).toEqual(to);
      });
    };
    moveTo({
      attacker: [2, MovementType.Jump],
      target: [-2, MovementType.Walk],
    });
    moveTo({
      attacker: [targetRow, mode],
      target: [targetRow, MovementType.Walk],
    });
    const leg = now().units.target.armor.right_leg;
    const turn = now().turn;
    while (now().turn === turn) {
      play((id) => {
        if (id !== 'attacker' || now().phase !== GamePhase.WeaponAttack) return;
        session.applyPhysicalAttack('attacker', 'target', 'leg-attack');
        queue.splice(0, queue.length, ...[6, 6, 1].flatMap((die) => [die, 3]));
      });
    }
    expect(
      session
        .getSession()
        .events.filter(
          ({ type }) => type === GameEventType.PhysicalAttackResolved,
        )
        .map(({ payload }) => payload),
    ).toEqual([
      expect.objectContaining({
        attackType: 'leg-attack',
        hit: true,
        damage: 4,
      }),
    ]);
    expect(now().units.target.armor.right_leg).toBe(leg - 4);
  },
);
