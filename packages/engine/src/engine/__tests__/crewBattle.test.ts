import { deriveCombatOutcome } from '@/lib/battle-session/outcome/combatOutcome';
import { gameUnitSchema } from '@/lib/events/replay/CombatLifecycleSharedSchemas';
/** 'Mechs with a crew of several people, played as a player's battle is. */
import {
  GameEventType,
  GameSide,
  type IAttackDeclaredPayload,
  type IGameCreatedPayload,
  type IGameEvent,
  type IPilotHitPayload,
  type IPilotWakeUpRolledPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { CREW_SWAP_ORDER_ID } from '@/types/gameplay/GameSessionStatusEvents';
import { MECH_CREW_ROLES } from '@/types/pilot/MechCrewType';
import {
  crewLosses,
  crewSwapOrders,
  gunnerModifier,
  pilotSeatModifier,
  primaryTargetLimit,
  techOfficerHeatModifier,
  withCockpitSeatKilled,
  withCrewSeats,
} from '@/utils/gameplay/crewSeats';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { movementCheckEvent } from '@/utils/gameplay/gameSessionMidMoveChecks';
import { deriveState } from '@/utils/gameplay/gameState/gameStateReducer';
import { calculateSideInitiativeModifier } from '@/utils/gameplay/initiativeModifiers';
import { resetPerTurnUnitFields } from '@/utils/gameplay/perTurnUnitFields';
import {
  createDamagePSR,
  resolvePSR,
} from '@/utils/gameplay/pilotingSkillRolls';
import { buildPsrUnitModifierInputs } from '@/utils/gameplay/pilotingSkillRolls/unitModifierInputs';
import { unitSystemStatus } from '@/utils/gameplay/unitOrders';

import { visibleOpponents } from '../aiMovementPlanning';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const MECHS = 'battlemechs/';
const TRIPOD = `${MECHS}6-dark-age/standard/'Battle Tripod' R-H3L-2X`;
const SUPERHEAVY = `${MECHS}6-dark-age/experimental/Poseidon PSD-V2`;
const QUADVEE = `${MECHS}6-dark-age/experimental/Harpagos Unknown`;
const CONSOLE = `${MECHS}2-star-league/experimental/Atlas AS7-D-DC`;
const ATLAS = `${MECHS}2-star-league/standard/Atlas AS7-D`;

const { Pilot, Gunner, TechOfficer, Commander } = MECH_CREW_ROLES;

/** A crew's 2d6 rolls: damage draws a pair for each single die. */
const PASSES = [3, 3, 3, 3];
const FAILS = [1, 1, 1, 1];

const unit = ({ session }: ICatalogBattle, id = 'target'): IUnitGameState =>
  session.getSession().currentState.units[id];

/** The Atlas' laser hits the head; the crew's rolls follow. */
function headHit(battle: ICatalogBattle, crewDice: readonly number[]) {
  const laser = battle.attacker.weapons.find(({ name }) =>
    /medium laser/i.test(name),
  )!;
  const { events } = battle.fire([laser.id], [6, 6, 6, 6, ...crewDice]);
  return events.find(({ type }) => type === GameEventType.PilotHit)
    ?.payload as IPilotHitPayload;
}

it('has each of the crew roll to stay awake, and wake alone', () => {
  const battle = catalogBattle(ATLAS, 3, TRIPOD);
  // A 2 fails and a 6 passes the 3 a first wound asks for.
  const hit = headHit(battle, [...PASSES, ...FAILS]);
  expect(hit).toMatchObject({
    totalWounds: 1,
    consciousnessCheckPassed: true,
    knockedOutRoles: [Gunner],
  });
  expect(unit(battle)).toMatchObject({
    pilotConscious: true,
    crewSeats: ['active', 'unconscious'],
  });
  expect(crewLosses(unit(battle))).toEqual(['Gunner Unconscious']);

  battle.nextWeaponPhase();
  battle.nextWeaponPhase();
  const rolls = battle.session
    .getSession()
    .events.filter(({ type }) => type === GameEventType.PilotWakeUpRolled)
    .map(({ payload }) => payload as IPilotWakeUpRolledPayload);
  expect(rolls).toMatchObject([{ crewRole: Gunner, awake: true }]);
  expect(crewLosses(unit(battle))).toEqual([]);
});

it('is out of the fight only once nobody is awake', () => {
  const battle = catalogBattle(ATLAS, 3, TRIPOD);
  expect(headHit(battle, [...FAILS, ...FAILS])).toMatchObject({
    consciousnessCheckPassed: false,
    knockedOutRoles: [Pilot, Gunner],
  });
  expect(unit(battle).pilotConscious).toBe(false);
});

it.each([
  [TRIPOD, -1, 2, 3],
  [SUPERHEAVY, -1, 2, 3],
  [QUADVEE, 0, 2, 3],
  [CONSOLE, 0, 0, 1],
] as const)(
  '%s: what each seat gives, and what its loss costs',
  (file, piloting, loss, targets) => {
    const whole = unit(catalogBattle(file, 3), 'attacker');
    const without = (role: typeof Pilot | typeof Gunner) =>
      withCrewSeats(whole, [role], 'unconscious');
    expect(gunnerModifier(whole)).toBe(0);
    expect(pilotSeatModifier(whole)).toBe(piloting);
    expect(gunnerModifier(without(Gunner))).toBe(loss);
    expect(pilotSeatModifier(without(Pilot))).toBe(loss);
    expect(primaryTargetLimit(whole)).toBe(targets);
    expect(primaryTargetLimit(without(Gunner))).toBe(1);
  },
);

it('rolls piloting with the seat of its pilot counted', () => {
  const whole = unit(catalogBattle(QUADVEE, 3), 'attacker');
  const seat = (state: typeof whole) =>
    resolvePSR({
      ...buildPsrUnitModifierInputs(state, null),
      psr: createDamagePSR('attacker'),
      componentDamage: state.componentDamage!,
      pilotWounds: 0,
      pilotingSkill: 5,
      diceRoller: () => 6,
    }).modifiers.find(({ source }) => source === 'cockpit')?.value;
  expect(seat(whole)).toBeUndefined();
  expect(seat(withCrewSeats(whole, [Pilot], 'unconscious'))).toBe(2);
});

it('adds 2 to the shots of a tripod whose gunner is out', () => {
  const battle = catalogBattle(TRIPOD, 3);
  const shot = () => {
    const { events } = battle.fire(
      [battle.attacker.weapons[0].id],
      [1, 1, 3, 3],
    );
    return events.find(({ type }) => type === GameEventType.AttackDeclared)
      ?.payload as IAttackDeclaredPayload;
  };
  const whole = shot().toHitNumber;
  battle.nextWeaponPhase();
  // The target's laser finds the head; only the gunner fails.
  battle.session.applyAttack('target', 'attacker', [
    battle.target.weapons.find(({ name }) => /medium laser/i.test(name))!.id,
  ]);
  battle.load([6, 6, 6, 6, ...PASSES, ...FAILS]);
  battle.session.advancePhase();
  expect(crewLosses(unit(battle, 'attacker'))).toEqual(['Gunner Unconscious']);
  // Its roll to come to fails at the end of the turn.
  battle.load(Array<number>(12).fill(1));
  battle.nextWeaponPhase();
  expect(crewLosses(unit(battle, 'attacker'))).toEqual(['Gunner Unconscious']);
  expect(shot().toHitNumber).toBe(whole + 2);
});

it('loses one of two in a command console to a cockpit hit', () => {
  const battle = catalogBattle(CONSOLE, 3);
  const whole = unit(battle, 'attacker');
  const initiative = (attacker: IUnitGameState) =>
    calculateSideInitiativeModifier(
      { ...battle.session.getSession().currentState, units: { attacker } },
      GameSide.Player,
    );
  expect(initiative(whole)).toBe(2);
  const cockpits = whole.criticalSlotManifest!.head.filter(
    ({ componentType }) => componentType === 'cockpit',
  );
  expect(cockpits).toHaveLength(2);
  const hit = withCockpitSeatKilled(whole, {
    componentType: 'cockpit',
    location: 'head',
    slotIndex: cockpits[1].slotIndex,
  });
  expect(crewLosses(hit)).toEqual([`${Commander} Dead`]);
  expect(hit.pilotConscious).toBe(true);
  expect(initiative(hit)).toBeLessThan(2);
});

it("gives a superheavy's tech officer 2 on every heat roll", () => {
  const whole = unit(catalogBattle(SUPERHEAVY, 3), 'attacker');
  expect(techOfficerHeatModifier(whole)).toBe(-2);
  expect(
    techOfficerHeatModifier(withCrewSeats(whole, [TechOfficer], 'unconscious')),
  ).toBe(0);
});

/** Seats whose skills cannot be mistaken for one another's. */
const SEATS = [
  { gunnery: 6, piloting: 2 },
  { gunnery: 1, piloting: 7 },
  { gunnery: 4, piloting: 5 },
];
const skills = ({ gunnery, piloting }: IUnitGameState) => [gunnery, piloting];

it.each([
  // All awake, without the pilot, without the second seat, without both.
  [TRIPOD, 2, [1, 2], [1, 7], [6, 2], [1, 2]],
  [SUPERHEAVY, 3, [1, 2], [1, 7], [6, 2], [4, 5]],
  [QUADVEE, 2, [1, 2], [1, 7], [6, 2], [1, 2]],
  [CONSOLE, 2, [6, 2], [1, 7], [6, 2], [6, 2]],
] as const)(
  '%s: fires and drives with the skills of who is awake',
  (file, seats, whole, noPilot, noSecond, neither) => {
    const crew = unit(
      catalogBattle(file, 3, ATLAS, [], {
        attackerPilot: { crewSkills: SEATS.slice(0, seats) },
      }),
      'attacker',
    );
    const second = file === CONSOLE ? Commander : Gunner;
    const pilotOut = withCrewSeats(crew, [Pilot], 'unconscious');
    const secondOut = withCrewSeats(crew, [second], 'dead');
    expect(skills(crew)).toEqual(whole);
    expect(skills(pilotOut)).toEqual(noPilot);
    expect(skills(secondOut)).toEqual(noSecond);
    expect(skills(withCrewSeats(crew, [Pilot, second], 'dead'))).toEqual(
      neither,
    );
    // Who wakes up takes the duty back, but not the controls of a console.
    expect(skills(withCrewSeats(pilotOut, [Pilot], 'active'))).toEqual(
      file === CONSOLE ? [1, 7] : whole,
    );
  },
);

it('shoots, drives and is judged by the skills of who took over', () => {
  const battle = catalogBattle(TRIPOD, 3, ATLAS, [], {
    attackerPilot: { crewSkills: SEATS.slice(0, 2) },
  });
  const declared = () =>
    battle
      .fire([battle.attacker.weapons[0].id], [1, 1, 3, 3])
      .events.find(({ type }) => type === GameEventType.AttackDeclared)
      ?.payload as IAttackDeclaredPayload;
  const whole = declared();
  battle.nextWeaponPhase();
  battle.session.applyAttack('target', 'attacker', [
    battle.target.weapons.find(({ name }) => /medium laser/i.test(name))!.id,
  ]);
  battle.load([6, 6, 6, 6, ...PASSES, ...FAILS]);
  battle.session.advancePhase();
  battle.load(Array<number>(12).fill(1));
  battle.nextWeaponPhase();
  // The pilot's 6 for the gunner's 1, and 2 for doing both.
  expect(declared().toHitNumber).toBe(whole.toHitNumber + 5 + 2);

  const session = battle.session.getSession();
  const [seen] = visibleOpponents(
    session,
    battle.session.getGrid(),
    GameSide.Opponent,
    new Map(),
    new Map([['attacker', 1]]),
  );
  expect(seen.gunnery).toBe(6);
  const psr = createDamagePSR('attacker');
  const trigger = (held: typeof session) =>
    movementCheckEvent(held, 0, 'attacker', psr).payload;
  expect(trigger(session)).toMatchObject({ basePilotingSkill: 2 });
  const { attacker } = session.currentState.units;
  const pilotOut = withCrewSeats(
    withCrewSeats(attacker, [Gunner], 'active'),
    [Pilot],
    'unconscious',
  );
  const units = { ...session.currentState.units, attacker: pilotOut };
  const currentState = { ...session.currentState, units };
  expect(trigger({ ...session, currentState })).toMatchObject({
    basePilotingSkill: 7,
  });
});

it.each([TRIPOD, QUADVEE, CONSOLE])(
  '%s: a crew recorded without skills of its own keeps the one pair',
  (file) => {
    const battle = catalogBattle(ATLAS, 3, file);
    const before = unit(battle);
    headHit(battle, [...FAILS, ...PASSES]);
    const after = unit(battle);
    expect(after.crewSeats).toEqual(['unconscious', 'active']);
    expect(skills(after)).toEqual(skills(before));
    expect(after).not.toHaveProperty('crewSkills');
    expect(after).not.toHaveProperty('seatAtControls');
  },
);

it("replays a battle with its crew's own skills, and reports who was hit", () => {
  const battle = catalogBattle(ATLAS, 3, TRIPOD, [], {
    targetPilot: { crewSkills: SEATS.slice(0, 2) },
  });
  headHit(battle, [...PASSES, ...FAILS]);
  const { events } = battle.session.getSession();
  const { units, ...rest } = events[0].payload as IGameCreatedPayload;
  const opening = { ...rest, units: units.map((u) => gameUnitSchema.parse(u)) };
  const saved = [{ ...events[0], payload: opening }, ...events.slice(1)];
  const replayed = deriveState('crew', saved as unknown as IGameEvent[]).units
    .target;
  expect(skills(unit(battle))).toEqual([6, 2]);
  expect(replayed).toMatchObject({
    gunnery: 6,
    piloting: 2,
    crewSeats: ['active', 'unconscious'],
  });
  const { unitDeltas } = deriveCombatOutcome(battle.session.getSession());
  expect(
    unitDeltas.map(({ unitId, pilotState }) => [unitId, pilotState.crewSeats]),
  ).toEqual([
    ['attacker', undefined],
    ['target', ['active', 'unconscious']],
  ]);
});

/** Swap at the end of the turn (Crew.java:1893-1904, MegaMek 48fcb2f64). */
describe('a command console whose crew swaps seats', () => {
  const console = (crewSkills: typeof SEATS | undefined = SEATS.slice(0, 2)) =>
    catalogBattle(CONSOLE, 3, ATLAS, [], { attackerPilot: { crewSkills } });
  const initiative = (battle: ICatalogBattle) =>
    calculateSideInitiativeModifier(
      {
        ...battle.session.getSession().currentState,
        units: { attacker: unit(battle, 'attacker') },
      },
      GameSide.Player,
    );
  /** The attacker orders in its own activation, after the target's. */
  const inTurn = ({ session }: ICatalogBattle) => {
    if (session.getActiveUnitId() === 'target')
      session.passActivation('target');
    return session;
  };
  const offered = (battle: ICatalogBattle) =>
    equipmentOrders(inTurn(battle).getSession(), 'attacker')
      .filter(({ weaponId }) => weaponId === CREW_SWAP_ORDER_ID)
      .map(({ on, label }) => [on, label]);
  const order = (battle: ICatalogBattle, on: boolean) =>
    inTurn(battle).switchEquipment('attacker', on, CREW_SWAP_ORDER_ID);

  it('keeps its seats until the turn ends, then fights with the other skills', () => {
    const battle = console();
    expect(offered(battle)).toEqual([[true, 'Swap Crew Seats']]);
    order(battle, true);
    expect(skills(unit(battle, 'attacker'))).toEqual([6, 2]);
    expect(unitSystemStatus(unit(battle, 'attacker'))).toContain(
      'Crew swaps seats at the end of the turn',
    );

    battle.nextWeaponPhase();
    expect(skills(unit(battle, 'attacker'))).toEqual([1, 7]);
    expect(offered(battle)).toEqual([[true, 'Swap Crew Seats']]);
    const { currentState, events, id } = battle.session.getSession();
    expect(deriveState(id, events).units).toEqual(currentState.units);
    // Once is once.
    battle.nextWeaponPhase();
    expect(skills(unit(battle, 'attacker'))).toEqual([1, 7]);
  });

  it('can take the order back', () => {
    const battle = console();
    order(battle, true);
    expect(offered(battle)).toEqual([[false, 'Keep Crew Seats']]);
    order(battle, false);
    battle.nextWeaponPhase();
    expect(skills(unit(battle, 'attacker'))).toEqual([6, 2]);
  });

  it('gives no commander bonus in the turn after, since the new commander drove', () => {
    const battle = console();
    expect(initiative(battle)).toBe(2);
    order(battle, true);
    expect(initiative(battle)).toBe(2);
    battle.nextWeaponPhase();
    // The point left is the Command 'Mech quirk of this design.
    expect(initiative(battle)).toBe(1);
    battle.nextWeaponPhase();
    expect(initiative(battle)).toBe(2);
  });

  it('stays as it is when the other one is out by then', () => {
    const ordered = { ...unit(console(), 'attacker'), crewSwap: 'ordered' };
    const next = (whole: IUnitGameState) =>
      resetPerTurnUnitFields(whole, { presence: 'explicit' });
    const alone = withCrewSeats(
      ordered as IUnitGameState,
      [Commander],
      'unconscious',
    );
    expect(skills(next(alone))).toEqual([6, 2]);
    expect(next(alone).crewSwap).toBeUndefined();
  });

  it('is not offered with the other one dead, or to another crew', () => {
    const alone = withCrewSeats(
      unit(console(), 'attacker'),
      [Commander],
      'dead',
    );
    expect(crewSwapOrders(alone)).toEqual([]);
    expect(crewSwapOrders(unit(catalogBattle(TRIPOD, 3), 'attacker'))).toEqual(
      [],
    );
  });

  it('tells nobody but its own side of the order', () => {
    const battle = console();
    order(battle, true);
    expect(
      battle.session
        .getSession()
        .events.find(({ type }) => type === GameEventType.EquipmentSwitched),
    ).toMatchObject({ visibility: 'actor-only' });
  });
});
