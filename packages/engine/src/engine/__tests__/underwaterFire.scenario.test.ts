/**
 * Guns under water: shorter ranges or none, and only what is in the water to
 * shoot at (MegaMek 48fcb2f64 Compute.java:1383-1465,
 * TWGameManager.java:8864-8912, ComputeTerrainMods.java:253).
 */
import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IDamageAppliedPayload,
} from '@/types/gameplay';

import { weaponOptions } from '@/lib/battle-session/soloBattleWeaponForecast';
import { createWeaponPlanningLegalityCheck } from '@/simulation/ai/AttackAIWeaponSelection';
import { GameEventType, MovementType } from '@/types/gameplay';

import { toAIUnitState } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { flood } from './flood';
import { hasFallen, hasMoved } from './unitCircumstances';

const TANK = 'vehicles/Manticore Heavy Tank';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** A medium laser in the left leg and one in the right arm. */
const WASP = 'battlemechs/3-succession-wars/standard/Wasp WSP-1Y';
const SCORPION = 'battlemechs/1-age-of-war/standard/Scorpion SCP-1N';
const HATAMOTO = 'battlemechs/5-civil-war/standard/Hatamoto-Kaeru HTM-35X';
const SUBMARINE = 'vehicles/Neptune Submarine (LRT)';

const SILENT = 'Weapon cannot fire underwater.';
const DRY_TARGET = 'Weapon underwater, but not target.';
const COVERED = 'Target underwater, but not weapon.';

/** The two units with water everywhere, or everywhere else. */
const lake = (
  attacker: string,
  distance: number,
  target: string,
  { depth = 1, dry = [] as readonly string[] } = {},
): ICatalogBattle =>
  flood(catalogBattle(attacker, distance, target), depth, dry);

const gunOf = (battle: ICatalogBattle, name: RegExp, location = /./) =>
  battle.session
    .getUnitWeapons('attacker')
    .find((w) => name.test(w.name) && location.test(w.location ?? 'none'))!;

/** What the forecast, the computer and the battle say of one shot. */
function shoot(battle: ICatalogBattle, name: RegExp, location?: RegExp) {
  const { session, attacker, target } = battle;
  const gun = gunOf(battle, name, location);
  const { units } = session.getSession().currentState;
  const { available, note } = weaponOptions(
    session.getSession(),
    session.getGrid(),
    attacker,
    'target',
  ).find(({ id }) => id === gun.id)!;
  const computer = createWeaponPlanningLegalityCheck(
    toAIUnitState(units.attacker, session.getUnitWeapons('attacker'), 4),
    toAIUnitState(units.target, target.weapons, 4),
    { grid: session.getGrid() },
  )(gun);
  const { events } = battle.fire([gun.id], [6, 6, 3, 3]);
  const payload = <T>(type: GameEventType) =>
    events.find((event) => event.type === type)?.payload as T | undefined;
  return {
    available,
    note,
    computer,
    refused: payload<IAttackInvalidPayload>(GameEventType.AttackInvalid)
      ?.details,
    declared: payload<IAttackDeclaredPayload>(GameEventType.AttackDeclared),
  };
}

const FIRES = { available: true, computer: true, refused: undefined };
const refusal = (refused: string) => ({
  available: false,
  note: refused,
  computer: false,
  refused,
});

describe('between two sealed tanks under water', () => {
  it.each([
    [2, 'short'],
    [4, 'medium'],
    [6, 'long'],
  ])('a medium laser at %i hexes is at %s range', (distance, range) => {
    const shot = shoot(lake(TANK, distance, TANK), /medium laser/i);
    expect(shot).toMatchObject(FIRES);
    expect(shot.declared).toMatchObject({ range });
  });

  it('a medium laser does not reach 7 hexes', () => {
    const shot = shoot(lake(TANK, 7, TANK), /medium laser/i);
    expect(shot).toMatchObject({ available: false, note: 'Out of range' });
    expect(shot.refused).toMatch(/7 hexes/);
  });

  it.each([/lrm/i, /srm/i])('missiles stay silent: %s', (name) => {
    expect(shoot(lake(TANK, 3, TANK), name)).toMatchObject(refusal(SILENT));
  });
});

it('says that a gun is silent before it speaks of the range', () => {
  const battle = lake(TANK, 12, TANK);
  const note = weaponOptions(
    battle.session.getSession(),
    battle.session.getGrid(),
    battle.attacker,
    'target',
  ).find(({ name }) => /srm/i.test(name))!.note;
  expect(note).toBe(SILENT);
});

it('a gun under water does not reach a target on land', () => {
  expect(
    shoot(lake(TANK, 3, TANK, { dry: ['target'] }), /medium laser/i),
  ).toMatchObject(refusal(DRY_TARGET));
});

it('a gun on land does not reach a target under water', () => {
  expect(
    shoot(lake(TANK, 3, TANK, { dry: ['attacker'] }), /medium laser/i),
  ).toMatchObject(refusal(COVERED));
});

describe("a 'Mech standing in depth 1", () => {
  it.each([
    ['its leg laser stops at 6 hexes', 7, /leg/i, false],
    ['its arm laser reaches as on land', 7, /arm/i, true],
    ['its leg laser fires at 6 hexes', 6, /leg/i, true],
  ])('%s', (_what, distance, location, available) => {
    expect(
      shoot(lake(WASP, distance, ATLAS), /laser/i, location).available,
    ).toBe(available);
  });

  it('fires the arm laser at land and not the one in its leg', () => {
    const onLand = () => lake(WASP, 3, ATLAS, { dry: ['target'] });
    expect(shoot(onLand(), /laser/i, /arm/i)).toMatchObject(FIRES);
    expect(shoot(onLand(), /laser/i, /leg/i)).toMatchObject(
      refusal(DRY_TARGET),
    );
  });

  it('has all its guns under water once it is prone', () => {
    const battle = lake(WASP, 3, ATLAS, { dry: ['target'] });
    const { attacker } = battle.session.getSession().currentState.units;
    hasFallen(battle.session, 'attacker', attacker.facing);
    expect(shoot(battle, /laser/i, /arm/i).refused).toBe(DRY_TARGET);
  });

  it('wets the guns in its legs when it jumps in, too', () => {
    const battle = lake(WASP, 3, ATLAS, { dry: ['target'] });
    hasMoved(battle.session, 'attacker', MovementType.Jump, 3);
    expect(shoot(battle, /laser/i, /leg/i)).toMatchObject(refusal(DRY_TARGET));
  });

  it('cannot reach a ship on the surface with its legs', () => {
    expect(shoot(lake(WASP, 3, SUBMARINE), /laser/i, /leg/i)).toMatchObject(
      refusal(
        'Partially submerged mek cannot fire leg weapons at surface naval vessels.',
      ),
    );
  });
});

describe("a shot under water at a standing 'Mech", () => {
  /** Where it did damage; the dice of the front table: 5 is the right leg, 7
   * the center torso. */
  function struck(
    attacker: string,
    dice: readonly number[],
    depth = 1,
    target = ATLAS,
  ) {
    const battle = lake(attacker, 3, target, { depth });
    const gun = gunOf(battle, /laser|srt/i, /leg/i);
    const { events } = battle.fire([gun.id], dice);
    return new Set(
      events
        .filter(({ type }) => type === GameEventType.DamageApplied)
        .map(({ payload }) => (payload as IDamageAppliedPayload).location),
    );
  }
  const LEG = [2, 3];
  const BODY = [3, 4];
  /** The right arm, which is a leg of a quad. */
  const ARM = [1, 3];

  it.each([
    ['strikes the leg', LEG, 1, ['right_leg']],
    ['misses the body above the water', BODY, 1, []],
    ['strikes the body once that is under water', BODY, 2, ['center_torso']],
  ])('%s with a laser', (_what, place, depth, locations) => {
    expect(struck(WASP, [6, 6, ...place], depth)).toEqual(new Set(locations));
  });

  it('strikes a front leg of a quad, but no arm', () => {
    expect(struck(WASP, [6, 6, ...ARM], 1, SCORPION)).toEqual(
      new Set(['right_arm']),
    );
    expect(struck(WASP, [6, 6, ...ARM])).toEqual(new Set());
  });

  it('strikes only the leg with torpedoes', () => {
    const volley = [6, 6, 6, 6, ...LEG, ...BODY, ...BODY, ...BODY];
    expect(struck(HATAMOTO, volley)).toEqual(new Set(['right_leg']));
    expect(struck(HATAMOTO, volley, 2)).toEqual(
      new Set(['right_leg', 'center_torso']),
    );
  });

  it('is recorded as such, and only where it matters', () => {
    const declared = (depth: number) =>
      shoot(lake(WASP, 3, ATLAS, { depth }), /laser/i, /leg/i).declared
        ?.weaponAttacks?.[0];
    expect(declared(1)).toMatchObject({ onlyLegs: true });
    expect(declared(2)).not.toHaveProperty('onlyLegs');
  });
});
