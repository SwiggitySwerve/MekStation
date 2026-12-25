/**
 * Every gun of an aircraft in flight fires over the brackets of the air: 6, 12,
 * 20 and 25, as far as the gun reaches, with no minimum range (MegaMek
 * 48fcb2f64 Compute.java:1469-1555, WeaponType.java:1097-1157).
 */
import type { IWeapon } from '@/types/gameplay/CombatWeaponTypes';

import { weaponAsFiredAt } from '@/simulation/ai/AILoadedWeapon';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  type IAttackDeclaredPayload,
  type IAttackInvalidPayload,
  type IGameSession,
} from '@/types/gameplay';
import { weaponsWhereItIs } from '@/utils/gameplay/aerospace/flightRanges';
import { stampFoldRevision } from '@/utils/gameplay/gameState/foldRevision';
import { mmlFiringModes, loadedWeapon } from '@/utils/gameplay/mmlRounds';

import { GameEngine } from '../GameEngine';
import { adapted, catalogBattle, pilot } from './catalogBattle';

const STUKA = 'aerospace/Stuka STU-K5';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/**
 * Two aircraft on a wide map, each unit of range 16 hexes apart, the target
 * `height` above. A steeper shot than one up for one along cannot be taken.
 */
function dogfight(height: number, attacker = STUKA) {
  const session = new GameEngine({
    seed: 5,
    mapRadius: 36,
  }).createInteractiveSession(
    [adapted(attacker, GameSide.Player, 'attacker')],
    [adapted(STUKA, GameSide.Opponent, 'target')],
    [pilot('attacker', GameSide.Player), pilot('target', GameSide.Opponent)],
  );
  while (session.getState().phase !== GamePhase.WeaponAttack)
    session.advancePhase();
  const held = session as unknown as { session: IGameSession };
  const { currentState, events } = held.session;
  const at = (id: string, r: number, facing: Facing, altitude: number) => {
    const unit = currentState.units[id]!;
    if (unit.combatState?.kind !== 'aero') throw new Error('No aircraft');
    const { state } = unit.combatState;
    const position = { q: 0, r };
    const flight = {
      path: [position],
      facings: [facing],
      straightHexes: 0,
      thrust: 0,
      thrustInOneHex: 0,
      descent: 0,
    };
    return {
      ...unit,
      position,
      facing,
      combatState: {
        kind: 'aero' as const,
        state: { ...state, altitude, offMap: false, flight },
      },
    };
  };
  const units = {
    ...currentState.units,
    attacker: at('attacker', 32, Facing.North, 1),
    target: at('target', 32 - 16 * (height + 1), Facing.South, 1 + height),
  };
  const placed = { ...currentState, units };
  stampFoldRevision(placed, events);
  held.session = { ...held.session, currentState: placed };
  return session;
}

const gun = (battle: ReturnType<typeof dogfight>, name: RegExp): IWeapon => {
  const found = battle
    .getUnitWeapons('attacker')
    .find((weapon) => name.test(weapon.name));
  if (!found) throw new Error(`No ${String(name)}`);
  return found;
};

/** What the shot needs for its range, or why it cannot be taken. */
function rangeOf(height: number, name: RegExp) {
  const battle = dogfight(height);
  const { id } = gun(battle, name);
  battle.applyAttack('attacker', 'target', [id]);
  const { events } = battle.getSession();
  const shot = events.find(({ type }) => type === GameEventType.AttackDeclared)
    ?.payload as IAttackDeclaredPayload | undefined;
  if (!shot)
    return (
      events.find(({ type }) => type === GameEventType.AttackInvalid)
        ?.payload as IAttackInvalidPayload
    ).reason;
  return shot.modifiers
    .filter(({ source, name: label }) => /range/i.test(`${source} ${label}`))
    .reduce((sum, { value }) => sum + value, 0);
}

it.each([
  // Each is at medium range on the ground here, or out of it.
  ['a medium laser at 5', 2, /^Medium Laser/, 0],
  ['SRMs at 5', 2, /^SRM/, 0],
  ['a medium laser at 7', 3, /^Medium Laser/, 'OutOfRange'],
  ['SRMs at 7', 3, /^SRM/, 'OutOfRange'],
  ['a large laser at 7', 3, /^Large Laser/, 2],
  // On the ground that is within their minimum of 6 and at short range.
  ['LRMs at 5', 2, /^LRM/, 0],
  ['LRMs at 7', 3, /^LRM/, 2],
])('fires %s over the brackets of the air', (_name, height, name, expected) => {
  expect(rangeOf(height, name)).toBe(expected);
});

it('keeps the ranges of the ground for a landed aircraft and for a target', () => {
  const [landed, flying] = [0, 5].map((altitude) => {
    const fighter = adapted(STUKA, GameSide.Player, 'fighter');
    return new GameEngine({ seed: 5, mapRadius: 6 }).createInteractiveSession(
      [
        {
          ...fighter,
          aerospaceInit: { ...fighter.aerospaceInit!, altitude },
        },
      ],
      [adapted(ATLAS, GameSide.Opponent, 'atlas')],
      [pilot('fighter', GameSide.Player), pilot('atlas', GameSide.Opponent)],
    );
  });
  const rows = (session: typeof landed, id: string) =>
    session!
      .getUnitWeapons(id)
      .map(({ name, minRange, shortRange, mediumRange, longRange }) =>
        [name, minRange, shortRange, mediumRange, longRange].join(' '),
      );
  expect(rows(landed, 'fighter')).toEqual(
    expect.arrayContaining(['LRM 20 6 7 14 21', 'Medium Laser 0 3 6 9']),
  );
  expect(rows(flying, 'fighter')).toEqual(
    expect.arrayContaining(['LRM 20 0 6 12 20', 'Medium Laser 0 6 6 6']),
  );
  expect(rows(flying, 'atlas')).toEqual(rows(landed, 'atlas'));
});

const reach = ({
  minRange,
  shortRange,
  mediumRange,
  longRange,
  extremeRange,
}: IWeapon) => [minRange, shortRange, mediumRange, longRange, extremeRange];

it.each([
  ['standard', 'clan-ammo-atm-12', [0, 6, 12, 12, undefined], 24],
  ['HE', 'clan-ammo-atm-12-he', [0, 6, 6, 6, undefined], 36],
  ['ER', 'clan-ammo-atm-12-er', [0, 6, 12, 20, 25], 12],
])(
  'gives an ATM in flight the reach of its %s rounds',
  (_n, type, ranges, damage) => {
    const weapon = gun(dogfight(2, 'aerospace/Turk D'), /^ATM/);
    const bin = {
      binId: 'bin',
      weaponType: type,
      location: 'fuselage',
      remainingRounds: 5,
      maxRounds: 5,
      isExplosive: true,
    };
    const loaded = loadedWeapon(weapon, undefined, { bin });
    expect(reach(loaded)).toEqual(ranges);
    expect(loaded.damage).toBe(damage);
    expect(reach(weaponAsFiredAt({ ammoState: { bin } }, weapon, 5))).toEqual(
      ranges,
    );
  },
);

it('gives an MML in flight the reach of its missiles', () => {
  const weapon = gun(dogfight(2, 'aerospace/Tatsu MIK-OF'), /^MML/);
  expect(reach(weapon)).toEqual([0, 6, 6, 6, undefined]);
  const long = loadedWeapon(weapon, 'LRM');
  expect(reach(long)).toEqual([0, 6, 12, 20, undefined]);
  expect(mmlFiringModes(weapon)).toBeDefined();
  expect(mmlFiringModes(long)).toBeUndefined();
});

it('gives the longest guns the last bracket and leaves artillery alone', () => {
  const guns = (file: string) => {
    const unit = adapted(file, GameSide.Player, 'a');
    const flown = catalogBattle(file, 18, STUKA).session.getSession()
      .currentState.units.attacker;
    return weaponsWhereItIs(unit.weapons, flown);
  };
  const light = guns('aerospace/Zugvogel Omni Support Aircraft Prime').find(
    ({ name }) => name === 'Light Gauss Rifle',
  )!;
  expect(reach(light)).toEqual([0, 6, 12, 20, 25]);
  const arrow = guns('aerospace/Planetlifter Tactical Support').find(
    ({ name }) => name === 'Arrow IV Launcher',
  )!;
  expect(arrow.inFlight).toBeUndefined();
});

it('gives a weapon the reach of its own class, where it differs', () => {
  const issedone = adapted('aerospace/Issedone D', GameSide.Player, 'a');
  const cannon = issedone.weapons.find(({ name }) => /AC\/8/.test(name));
  // It has attack values to long range and yet reaches short only.
  expect(cannon?.airReach).toBe('short');
});

it('has the computer fire what reaches, and no more', () => {
  const fired = (height: number) => {
    const session = dogfight(height);
    session.runAITurn(GameSide.Player);
    const names = session
      .getSession()
      .events.filter(({ type }) => type === GameEventType.AttackDeclared)
      .flatMap(
        ({ payload }) => (payload as IAttackDeclaredPayload).weaponAttacks!,
      )
      .map(({ weaponName }) => weaponName);
    return Array.from(new Set(names)).sort();
  };
  expect(fired(2)).toContain('Medium Laser');
  const far = fired(3);
  expect(far).toContain('Large Laser');
  expect(far).not.toContain('Medium Laser');
  expect(far).not.toContain('SRM 4');
});
