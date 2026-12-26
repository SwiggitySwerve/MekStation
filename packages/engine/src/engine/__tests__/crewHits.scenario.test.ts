/**
 * A named crew whose pilot came in wounded: each person counts and dies by
 * their own hits (MegaMek 48fcb2f64 TWGameManager.java:18987-19099).
 */
import { deriveUnitCombatDeltas } from '@/lib/battle-session/outcome/combatOutcome';
import {
  buildScenario,
  createMediumLaser,
  runPhaseWithResult,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackEvents.test-helpers';
import { applyRunnerHeatPilotDamage } from '@/simulation/runner/phases/heatPilotDamage';
import {
  GameEventType,
  type IGameEvent,
  type IGameSession,
  type IGameUnit,
  type IPilotHitPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { MECH_CREW_ROLES } from '@/types/pilot/MechCrewType';
import {
  shownHits,
  withCockpitSeatKilled,
  withCrewSeats,
} from '@/utils/gameplay/crewSeats';
import { resolveCriticalHits } from '@/utils/gameplay/criticalHitResolution';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import { createCriticalHitResolvedEvent } from '@/utils/gameplay/gameEvents';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import {
  applyEvent,
  deriveState,
} from '@/utils/gameplay/gameState/gameStateReducer';
import { resolveSuffocation } from '@/utils/gameplay/hullBreach';
import { rollPilotWakeUps } from '@/utils/gameplay/pilotWakeUp';
import { buildWeaponAttackAttackerToHitState } from '@/utils/gameplay/toHit/stateHydration';
import { appendPilotDamage } from '@/utils/gameplay/unitFall';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const MECHS = 'battlemechs/';
const TRIPOD = `${MECHS}6-dark-age/standard/'Battle Tripod' R-H3L-2X`;
const CONSOLE = `${MECHS}2-star-league/experimental/Atlas AS7-D-DC`;
const ATLAS = `${MECHS}2-star-league/standard/Atlas AS7-D`;
const { Pilot, Gunner } = MECH_CREW_ROLES;

const SEATS = [
  { gunnery: 6, piloting: 2 },
  { gunnery: 1, piloting: 7 },
];

const targetOf = ({ currentState }: Pick<IGameSession, 'currentState'>) =>
  currentState.units.target!;
const stateOf = ({ session }: ICatalogBattle) => targetOf(session.getSession());

/** A battle against a crew whose pilot has `pilotWounds` from the campaign. */
function against(
  pilotWounds: number,
  {
    file = TRIPOD,
    named = true,
    piloting,
    headArmor,
  }: {
    file?: string;
    named?: boolean;
    piloting?: number;
    headArmor?: number;
  } = {},
) {
  const { armor, structure, ammoState } = stateOf(
    catalogBattle(ATLAS, 3, file),
  );
  const targetPilot: Partial<IGameUnit> = {
    ...(named && {
      crewSkills: SEATS.map((seat) => ({
        ...seat,
        ...(piloting && { piloting }),
      })),
    }),
    campaignCondition: {
      pilotWounds,
      heat: 0,
      armor: { ...armor, head: headArmor ?? armor.head! },
      structure,
      ammo: Object.fromEntries(
        Object.entries(ammoState ?? {}).map(([bin, { remainingRounds }]) => [
          bin,
          remainingRounds,
        ]),
      ),
    },
  };
  return catalogBattle(ATLAS, 3, file, [], {
    targetPilot,
    ...(headArmor === undefined && {
      conditions: createEnvironmentalConditions({ atmosphere: 'vacuum' }),
    }),
  });
}

/** One hit to the head; each of `faces` is the pair one of the crew rolls. */
function headHit(battle: ICatalogBattle, ...faces: number[]) {
  const laser = battle.attacker.weapons.find(({ name }) =>
    /medium laser/i.test(name),
  )!;
  const { events } = battle.fire(
    [laser.id],
    [6, 6, 6, 6, ...faces.flatMap((face) => [face, face, face, face])],
  );
  return events.find(({ type }) => type === GameEventType.PilotHit)
    ?.payload as IPilotHitPayload;
}

const resultOf = (session: IGameSession) =>
  deriveUnitCombatDeltas(session).find(({ unitId }) => unitId === 'target')!
    .pilotState;

const hurt = (session: IGameSession, wounds: number, ...dice: number[]) =>
  appendPilotDamage(
    {
      session,
      unitId: 'target',
      d6Roller: () => dice.shift() ?? 6,
    } as Parameters<typeof appendPilotDamage>[0],
    wounds,
    'fall',
  ) as IGameSession;

it('kills the wounded pilot alone, and the gunner takes over', () => {
  const battle = against(5);
  // Only the gunner rolls: a 6 against the 3 of a first hit.
  expect(headHit(battle, 3)).toMatchObject({
    totalWounds: 1,
    pilotExtraHits: 5,
    consciousnessCheckPassed: true,
  });
  expect(stateOf(battle)).toMatchObject({
    crewSeats: ['dead', 'active'],
    pilotConscious: true,
    destroyed: false,
    gunnery: 1,
    piloting: 7,
  });
  // What the unit's details show from now on is the gunner.
  expect(shownHits(stateOf(battle))).toBe(1);
  expect(resultOf(battle.session.getSession())).toMatchObject({
    wounds: 6,
    killed: false,
    crewSeats: ['dead', 'active'],
  });
});

it('ends the unit once the others have six hits too', () => {
  const battle = against(5);
  headHit(battle, 3);
  const four = hurt(battle.session.getSession(), 4);
  expect(targetOf(four).destroyed).toBe(false);
  const five = hurt(four, 1);
  expect(targetOf(five)).toMatchObject({
    destroyed: true,
    destructionCause: 'pilot_death',
    pilotConscious: false,
  });
  // Not held at six: less the opening's five it is what the others took.
  expect(resultOf(five)).toMatchObject({ wounds: 11, killed: true });
});

it('has each roll to stay awake, and to wake, by their own hits', () => {
  const battle = against(4);
  expect(shownHits(stateOf(battle))).toBe(4);
  // A 6 fails the 11 of a fifth hit and passes the 3 of a first.
  expect(headHit(battle, 3, 3)).toMatchObject({
    totalWounds: 1,
    pilotExtraHits: 4,
    knockedOutRoles: [Pilot],
  });
  expect(stateOf(battle).crewSeats).toEqual(['unconscious', 'active']);
  expect(shownHits(stateOf(battle))).toBe(5);
  expect(rollPilotWakeUps(stateOf(battle), [], 9, () => 3)).toMatchObject([
    { crewRole: Pilot, targetNumber: 11, awake: false },
  ]);
});

it('keeps one count for a crew nobody named', () => {
  const battle = against(5, { named: false });
  expect(stateOf(battle)).toMatchObject({ pilotWounds: 5 });
  expect(stateOf(battle)).not.toHaveProperty('pilotExtraHits');
  expect(headHit(battle, 3, 3)).not.toHaveProperty('pilotExtraHits');
  expect(stateOf(battle)).toMatchObject({ pilotWounds: 6, destroyed: true });
});

it('replays to the same crew', () => {
  const battle = against(5);
  headHit(battle, 3);
  const { events, currentState } = battle.session.getSession();
  const saved = JSON.parse(JSON.stringify(events)) as IGameEvent[];
  const { crewSeats, pilotWounds, pilotExtraHits, gunnery } =
    currentState.units.target!;
  expect(deriveState('crew', saved).units.target).toMatchObject({
    crewSeats,
    pilotWounds,
    pilotExtraHits,
    gunnery,
  });
});

const consoleSlots = (unit: IUnitGameState) =>
  unit.criticalSlotManifest!.head!.filter(
    ({ componentType }) => componentType === 'cockpit',
  );

it('leaves a pilot whose partner dies in the cockpit with all their hits', () => {
  const whole = stateOf(against(4, { file: CONSOLE }));
  const alone = withCockpitSeatKilled(whole, {
    componentType: 'cockpit',
    location: 'head',
    slotIndex: consoleSlots(whole)[1]!.slotIndex,
  });
  expect(alone).toMatchObject({ pilotWounds: 4, pilotExtraHits: undefined });
  expect(shownHits(alone)).toBe(4);
});

/**
 * A head hit that hurts everybody and, through the open head, kills the
 * pilot's partner at the console. The log lists the critical first.
 */
function partnerDiesInTheHit(pilotWounds: number) {
  const battle = against(pilotWounds, { file: CONSOLE, headArmor: 3 });
  const laser = battle.attacker.weapons.find(({ name }) =>
    /medium laser/i.test(name),
  )!;
  // Sixes hit the head and keep awake those who roll; a pilot on the sixth hit
  // does not. Then one critical, in the head's fourth slot.
  const sixes = Array<number>(pilotWounds < 5 ? 12 : 8).fill(6);
  battle.fire([laser.id], [...sixes, ...Array<number>(12).fill(4)]);
  return battle;
}

it('keeps the hits of a pilot whose partner dies in the same shot', () => {
  const battle = partnerDiesInTheHit(3);
  expect(stateOf(battle)).toMatchObject({
    crewSeats: ['active', 'dead'],
    pilotWounds: 4,
    destroyed: false,
  });
  expect(resultOf(battle.session.getSession()).wounds).toBe(4);
});

it('ends the unit when the shot is also the sixth hit of the pilot', () => {
  const battle = partnerDiesInTheHit(5);
  expect(stateOf(battle)).toMatchObject({
    destroyed: true,
    destructionCause: 'pilot_death',
    pilotConscious: false,
  });
  expect(
    battle.session
      .getSession()
      .events.filter(({ type }) => type === GameEventType.UnitDestroyed),
  ).toHaveLength(1);
});

it.each([
  [3, { crewSeats: ['active', 'dead'], pilotWounds: 4, destroyed: false }],
  [5, { destroyed: true, pilotConscious: false }],
])(
  'does the same in the simulator to a pilot with %i hits, and so does its log',
  (pilotWounds, left) => {
    const crew = stateOf(against(pilotWounds, { file: CONSOLE, headArmor: 3 }));
    const laser = createMediumLaser();
    const { state, weaponsByUnit } = buildScenario({
      attackerWeapons: [laser],
      targetStateOverride: {
        ...crew,
        id: 'opponent-1',
        position: { q: 1, r: 0 },
      },
    });
    const after = runPhaseWithResult({
      state,
      weaponsByUnit,
      manifestsByUnit: new Map([['opponent-1', crew.criticalSlotManifest!]]),
      botPlayer: new ScriptedAttackAI(laser.id),
      // The head, then one critical in its fourth slot.
      random: new SequenceRandom([
        ...Array<number>(6).fill(6),
        ...Array<number>(10).fill(4),
      ]),
    });
    expect(after.state.units['opponent-1']).toMatchObject(left);
    const replayed = after.events.reduce(applyEvent, state);
    expect(replayed.units['opponent-1']).toMatchObject(left);
    expect(
      after.events.filter(({ type }) => type === GameEventType.UnitDestroyed),
    ).toHaveLength(left.destroyed ? 1 : 0);
  },
);

it('counts the hits of whoever fires the guns', () => {
  const hitsAtTheGuns = (unit: IUnitGameState) =>
    buildWeaponAttackAttackerToHitState(unit, 4).pilotWounds;
  // A console's pilot also fires; a tripod has a gunner for that.
  const console = stateOf(against(3, { file: CONSOLE }));
  expect(hitsAtTheGuns(console)).toBe(3);
  expect(hitsAtTheGuns(withCrewSeats(console, [Pilot], 'dead'))).toBe(0);
  const tripod = stateOf(against(3));
  expect(hitsAtTheGuns(tripod)).toBe(0);
  expect(hitsAtTheGuns(withCrewSeats(tripod, [Gunner], 'dead'))).toBe(3);
});

it.each([
  ['lives on after a cockpit hit on one of two', undefined, false],
  ['is lost with the last one alive', ['dead', 'active'] as const, true],
])('a command console %s', (_what, crewSeats, lost) => {
  const target = stateOf(against(4, { file: CONSOLE }));
  const slots = consoleSlots(target);
  const { events } = resolveCriticalHits(
    'target',
    'head',
    { head: [slots[0]!, slots[1]!] },
    target.componentDamage!,
    // The second of two slots.
    () => 6,
    1,
    { target, crewSeats },
  );
  expect(events.some(({ type }) => type === 'critical_hit_resolved')).toBe(
    true,
  );
  expect(events.some(({ type }) => type === 'unit_destroyed')).toBe(lost);
});

it('counts the same way in the simulator', () => {
  const unit = stateOf(against(5));
  const events: IGameEvent[] = [];
  const after = applyRunnerHeatPilotDamage({
    events,
    gameId: 'game',
    turn: 1,
    unitId: 'target',
    unit,
    heat: 15,
    lifeSupportHits: 1,
    d6Roller: () => 3,
  });
  expect(events[0]!.payload).toMatchObject({
    totalWounds: 1,
    pilotExtraHits: 5,
    consciousnessCheckPassed: true,
  });
  expect(after).toMatchObject({
    crewSeats: ['dead', 'active'],
    pilotConscious: true,
    destroyed: false,
    gunnery: 1,
  });
});

it('has both of a crew roll when the air runs out', () => {
  const session = against(4).session.getSession();
  const slot = targetOf(session).criticalSlotManifest!.head!.find(
    ({ componentType }) => componentType === 'life_support',
  )!;
  const leaking = appendEvent(
    session,
    createCriticalHitResolvedEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      session.currentState.phase,
      'target',
      'head',
      slot.slotIndex,
      slot.componentType,
      slot.componentName,
      'life support hit',
      true,
    ),
  );
  const after = resolveSuffocation(leaking, () => 1);
  expect(after.events.at(-1)!.payload).toMatchObject({
    source: 'suffocation',
    knockedOutRoles: [Pilot, Gunner],
    pilotExtraHits: 4,
  });
  expect(targetOf(after).pilotConscious).toBe(false);
  expect(targetOf(resolveSuffocation(leaking, () => 3)).crewSeats).toEqual([
    'unconscious',
    'active',
  ]);
});

it('counts a bad ejection for each of the crew', () => {
  // A piloting of 8 makes sure that a 2 misses.
  const battle = against(5, { piloting: 8 });
  battle.load([1, 1, ...Array<number>(8).fill(6)]);
  battle.session.ejectUnit('target');
  const state = stateOf(battle);
  expect(state).toMatchObject({ hasEjected: true, destroyed: false });
  expect(state.crewSeats).toEqual(['dead', 'active']);
  expect(resultOf(battle.session.getSession()).killed).toBe(false);
});
