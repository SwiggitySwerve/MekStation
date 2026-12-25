/** 'Mechs with a crew of several people, played as a player's battle is. */
import {
  GameEventType,
  GameSide,
  type IAttackDeclaredPayload,
  type IPilotHitPayload,
  type IPilotWakeUpRolledPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { MECH_CREW_ROLES } from '@/types/pilot/MechCrewType';
import {
  crewLosses,
  gunnerModifier,
  pilotSeatModifier,
  primaryTargetLimit,
  techOfficerHeatModifier,
  withCockpitSeatKilled,
  withCrewSeats,
} from '@/utils/gameplay/crewSeats';
import { calculateSideInitiativeModifier } from '@/utils/gameplay/initiativeModifiers';
import {
  createDamagePSR,
  resolvePSR,
} from '@/utils/gameplay/pilotingSkillRolls';
import { buildPsrUnitModifierInputs } from '@/utils/gameplay/pilotingSkillRolls/unitModifierInputs';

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
