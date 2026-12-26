/**
 * Pilot abilities that change a to-hit number, on catalog units in a player's
 * battle: the number the board forecasts and the number the attack declares.
 */
import type {
  IAttackDeclaredPayload,
  IEnvironmentalConditions,
  IGameUnit,
} from '@/types/gameplay';
import type { WeaponFireMode } from '@/types/gameplay/IndirectFireInterfaces';

import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { projectCommittedAttack } from '@/utils/gameplay/combatProjection.committedAttack';
import { DEFAULT_ENVIRONMENTAL_CONDITIONS } from '@/utils/gameplay/environmentalModifiers';
import { projectAssignedPilotAbilities } from '@/utils/gameplay/pilotAbilityProjection';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import {
  catalogBattle,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';
import { plain } from './catalogQuirks.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const CATAPULT = 'battlemechs/1-age-of-war/standard/Catapult CPLT-C1';
const LOCUST = 'battlemechs/1-age-of-war/standard/Locust LCT-1V';
const MAD_CAT = 'battlemechs/3-succession-wars/advanced/Mad Cat Prime';
/** Without its quirks: a Combat Computer would sink the heat asked about. */
const BLACK_HAWK = plain('Black Hawk Prime');
const FIGHTER = 'aerospace/Sparrowhawk SPR-H5';

interface IShot {
  readonly attacker?: string;
  readonly target?: string;
  readonly distance?: number;
  /** The first mount with this name. */
  readonly weapon?: string;
  readonly mode?: WeaponFireMode;
  readonly setting?: ICatalogBattleSetting;
  /** Runs before the shot, in the first weapon phase. */
  readonly before?: (battle: ICatalogBattle) => void;
}

const mount = ({ attacker }: ICatalogBattle, name: string): string => {
  const found = attacker.weapons.find((weapon) => weapon.name === name);
  if (!found) throw new Error(`No ${name}`);
  return found.id;
};

const declarations = ({ session }: ICatalogBattle) =>
  session
    .getSession()
    .events.filter(({ type }) => type === GameEventType.AttackDeclared)
    .map(({ payload }) => payload as IAttackDeclaredPayload);

/** What the board forecasts for this mount, before it is declared. */
function forecast(
  { session, attacker }: ICatalogBattle,
  targetId: string,
  weaponId: string,
  mode?: WeaponFireMode,
): number | undefined {
  const live = session.getSession();
  const modes = mode && { [weaponId]: mode };
  const { units } = live.currentState;
  return projectCommittedAttack({
    input: {
      session: live,
      grid: session.getGrid(),
      attackerId: 'attacker',
      targetId,
      weaponModesByWeaponId: modes,
    },
    weaponAttacks: buildWeaponAttacks(
      [weaponId],
      attacker.weapons,
      'attacker',
      modes,
      { attackerUnit: units.attacker },
    ),
    targetHex: units[targetId].position,
  })?.weaponRangeOptions[0]?.toHitNumber;
}

/** The declared to-hit number of one mount; the forecast must agree. */
function toHit({
  attacker = ATLAS,
  target = ATLAS,
  distance = 3,
  weapon = 'Medium Laser',
  mode,
  setting,
  before,
}: IShot): number {
  const battle = catalogBattle(attacker, distance, target, [], setting);
  before?.(battle);
  const id = mount(battle, weapon);
  const predicted = forecast(battle, 'target', id, mode);
  battle.session.applyAttack(
    'attacker',
    'target',
    [id],
    mode && { [id]: mode },
  );
  const declared = declarations(battle).at(-1)!;
  const number =
    declared.weaponAttacks?.[0]?.toHitNumber ?? declared.toHitNumber;
  expect(predicted).toBe(number);
  return number;
}

/** How much the pilot changes the number of this shot. */
function change(
  pilot: Partial<IGameUnit>,
  shot: IShot = {},
  side: 'attackerPilot' | 'targetPilot' = 'attackerPilot',
): number {
  const without = toHit(shot);
  return (
    toHit({ ...shot, setting: { ...shot.setting, [side]: pilot } }) - without
  );
}

const weather = (
  conditions: Partial<IEnvironmentalConditions>,
): ICatalogBattleSetting => ({
  conditions: { ...DEFAULT_ENVIRONMENTAL_CONDITIONS, ...conditions },
});

/** Play on to the next movement phase, move, and return to weapon fire. */
function move(
  { session, nextWeaponPhase }: ICatalogBattle,
  unitId: string,
  movement: MovementType,
): void {
  while (session.getSession().currentState.phase !== GamePhase.Movement) {
    session.advancePhase();
  }
  const { position, facing } = session.getSession().currentState.units[unitId];
  session.applyMovement(unitId, position, facing, movement);
  nextWeaponPhase();
}

describe('Weapon Specialist', () => {
  const specialist = (designatedWeaponType: string) => ({
    abilities: ['weapon_specialist'],
    designatedWeaponType,
  });

  // The picker's names against the names catalog weapons carry in battle;
  // MegaMek gives Inner Sphere and Clan weapons one name
  // (ComputeAbilityMods.java:124).
  it.each([
    ['AC/20', ATLAS, 'AC/20'],
    ['LRM-20', ATLAS, 'LRM 20'],
    ['SRM-6', ATLAS, 'SRM 6'],
    ['LRM-20', MAD_CAT, 'LRM 20 (Clan)'],
    ['ER Medium Laser', MAD_CAT, 'ER Medium Laser (Clan)'],
    ['Machine Gun', MAD_CAT, 'Machine Gun (Clan)'],
  ])('picked as %s aims the %s guns', (picked, attacker, weapon) => {
    expect(change(specialist(picked), { attacker, weapon })).toBe(-2);
  });

  it('keeps the choice a saved pilot made', () => {
    const saved = projectAssignedPilotAbilities({
      abilities: [
        {
          abilityId: 'weapon-specialist',
          acquiredDate: '3050-01-01',
          designation: {
            kind: 'weapon_type',
            weaponTypeId: 'lrm_20',
            displayLabel: 'LRM-20',
          },
        },
      ],
    });
    expect(change(saved, { weapon: 'LRM 20' })).toBe(-2);
  });

  it('does not reach a different weapon', () => {
    expect(change(specialist('LRM-2'), { weapon: 'LRM 20' })).toBe(0);
  });
});

describe('Gunnery Specialization', () => {
  const ballistic = {
    abilities: ['specialist'],
    designatedWeaponCategory: 'ballistic',
  };

  it('helps its class and hinders the others', () => {
    expect(change(ballistic, { weapon: 'AC/20' })).toBe(-1);
    expect(change(ballistic)).toBe(1);
  });

  // ComputeAbilityMods.java:124-127.
  it('gives way to Weapon Specialist on the same shot', () => {
    expect(
      change(
        {
          abilities: ['specialist', 'weapon_specialist'],
          designatedWeaponCategory: 'ballistic',
          designatedWeaponType: 'AC/20',
        },
        { weapon: 'AC/20' },
      ),
    ).toBe(-2);
  });
});

describe('Gunnery: Energy, Missile and Ballistic', () => {
  it.each([
    ['gunnery_laser', 'Medium Laser', 'LRM 20'],
    ['gunnery_missile', 'LRM 20', 'AC/20'],
    ['gunnery_ballistic', 'AC/20', 'Medium Laser'],
  ])('%s helps the %s and not the %s', (ability, helped, other) => {
    const pilot = { abilities: [ability] };
    expect(change(pilot, { weapon: helped })).toBe(-1);
    expect(change(pilot, { weapon: other })).toBe(0);
  });

  it('counts a Plasma Rifle as an energy weapon', () => {
    const shot = {
      attacker: 'battlemechs/5-civil-war/advanced/Fafnir FNR-5WB',
      weapon: 'Plasma Rifle',
    };
    expect(change({ abilities: ['gunnery_laser'] }, shot)).toBe(-1);
  });
});

describe('Range abilities', () => {
  // The Atlas's Medium Laser: short to 3, medium to 6, long to 9.
  it('Sniper halves the range modifier', () => {
    expect(change({ abilities: ['sniper'] }, { distance: 6 })).toBe(-1);
  });

  // Entity.java:12725-12815.
  it.each([
    ['medium', 3, 2],
    ['medium', 6, -2],
    ['long', 3, 4],
    ['long', 6, 0],
    ['long', 8, -4],
    ['extreme', 3, 6],
    ['short', 3, 0],
    ['short', 6, 0],
  ])('Range Master (%s) at %i hexes: %i', (bracket, distance, by) => {
    const pilot = {
      abilities: ['range_master'],
      designatedRangeBracket: bracket,
    } as Partial<IGameUnit>;
    expect(change(pilot, { distance })).toBe(by);
  });

  it('halves the swapped short range for a Sniper', () => {
    const pilot = {
      abilities: ['range_master', 'sniper'],
      designatedRangeBracket: 'long',
    } as Partial<IGameUnit>;
    expect(change(pilot, { distance: 3 })).toBe(2);
  });
});

describe('Other ranged abilities', () => {
  const jump = (battle: ICatalogBattle) =>
    move(battle, 'attacker', MovementType.Jump);

  it.each([
    ['jumping_jack', -2],
    ['hopping_jack', -1],
  ])('%s after a jump: %i', (ability, by) => {
    const shot = { attacker: CATAPULT, before: jump };
    expect(change({ abilities: [ability] }, shot)).toBe(by);
  });

  it('Multi-Tasker eases the secondary target', () => {
    const secondary = (abilities: readonly string[]) => {
      const battle = catalogBattle(ATLAS, 3, ATLAS, [], {
        foe: ATLAS,
        attackerPilot: { abilities },
      });
      const [first, second] = battle.attacker.weapons.filter(
        ({ name }) => name === 'Medium Laser',
      );
      battle.session.applyVolley('attacker', [
        { targetId: 'target', weaponIds: [first.id], modesByWeaponId: {} },
        { targetId: 'foe', weaponIds: [second.id], modesByWeaponId: {} },
      ]);
      return declarations(battle)[1].toHitNumber;
    };
    expect(secondary(['multi_tasker']) - secondary([])).toBe(-1);
  });

  it('Oblique Attacker eases indirect fire', () => {
    const shot = {
      attacker: CATAPULT,
      distance: 8,
      weapon: 'LRM 15',
      mode: 'Indirect' as const,
      setting: {
        friend: ATLAS,
        woods: [
          { q: -2, r: 1 },
          { q: -2, r: 2 },
        ],
      },
      before: ({ nextWeaponPhase }: ICatalogBattle) => nextWeaponPhase(),
    };
    expect(change({ abilities: ['oblique_attacker'] }, shot)).toBe(-1);
  });

  it('Shaky Stick protects an airborne target', () => {
    const shot = { target: FIGHTER, distance: 1 };
    expect(change({ abilities: ['shaky_stick'] }, shot, 'targetPilot')).toBe(1);
  });

  it.each(['vdni', 'bvdni'])('%s aims with the implant', (ability) => {
    expect(change({ abilities: [ability] })).toBe(-1);
  });

  it('Some Like It Hot eases the heat penalty', () => {
    const hot = (abilities: readonly string[]) => {
      const battle = catalogBattle(BLACK_HAWK, 3, ATLAS, [], {
        attackerPilot: { abilities },
      });
      // Nine lasers leave 9 heat after sinking: +1.
      battle.fire(
        battle.attacker.weapons.slice(0, 9).map(({ id }) => id),
        [],
      );
      battle.nextWeaponPhase();
      const laser = battle.attacker.weapons[0].id;
      battle.session.applyAttack('attacker', 'target', [laser]);
      return declarations(battle)
        .at(-1)!
        .modifiers.find(({ name }) => name === 'Heat')!.value;
    };
    expect(hot(['some_like_it_hot']) - hot([])).toBe(-1);
  });

  it('Forest Ranger protects a target that walked into woods', () => {
    const shot = {
      target: LOCUST,
      distance: 5,
      setting: { woods: [{ q: -2, r: -3 }] },
    };
    const pilot = { abilities: ['tm_forest_ranger'] };
    expect(change(pilot, shot, 'targetPilot')).toBe(1);
  });

  it('Swamp Beast protects a target that ran through a swamp', () => {
    const swamp = (battle: ICatalogBattle) => {
      const { position } =
        battle.session.getSession().currentState.units.target;
      const hexes = battle.session.getGrid().hexes as Map<string, object>;
      const key = `${position.q},${position.r}`;
      hexes.set(key, { ...hexes.get(key), terrain: 'swamp' });
      move(battle, 'target', MovementType.Run);
    };
    const pilot = { abilities: ['tm_swamp_beast'] };
    expect(change(pilot, { before: swamp }, 'targetPilot')).toBe(1);
  });
});

describe('Weather and darkness', () => {
  const rain = weather({ precipitation: 'heavy_rain' });
  const night = weather({ light: 'pitch_black' });
  // Walking is slow in the dark, so these stay where they deploy.
  const far = { distance: 10, weapon: 'LRM 20' };

  // ComputeEnvironmentalToHitMods.java:129.
  it('Weathered takes one off the weather', () => {
    const pilot = { abilities: ['weathered'] };
    expect(change(pilot, { ...far, setting: rain })).toBe(-1);
    expect(change(pilot, far)).toBe(0);
    expect(change(pilot, { ...far, setting: night })).toBe(0);
  });

  // AbstractAttackAction.java:243.
  it('Blind Fighter takes one off the darkness', () => {
    const pilot = { abilities: ['blind_fighter'] };
    expect(change(pilot, { ...far, setting: night })).toBe(-1);
    expect(change(pilot, far)).toBe(0);
    expect(change(pilot, { ...far, setting: rain })).toBe(0);
  });

  it('Environmental Specialist (Light) works on a target nothing lights', () => {
    const pilot = {
      abilities: ['env_specialist'],
      designatedEnvironment: 'light',
    };
    expect(change(pilot, { ...far, setting: night })).toBe(-1);
  });
});

describe('Implants', () => {
  const night = weather({ light: 'pitch_black' });
  const ei = { abilities: ['ei_implant'] };
  const far = { distance: 10, weapon: 'LRM 20' };

  // AbstractAttackAction.java:137.
  it('Enhanced Imaging sees in the dark', () => {
    // The target's searchlight leaves 1 of pitch black's 4 to take off.
    expect(change(ei, { ...far, setting: night })).toBe(-1);
    expect(change(ei, far)).toBe(0);
  });

  // Compute.java:3262-3272, LosEffects.java:1116-1124.
  it('Enhanced Imaging takes one off each hex of heavy woods', () => {
    const inWoods = { setting: { woods: [{ q: -2, r: -4 }] }, distance: 6 };
    const through = { setting: { woods: [{ q: -2, r: -1 }] }, distance: 6 };
    expect(change(ei, inWoods)).toBe(-1);
    expect(change(ei, through)).toBe(-1);
  });

  // ComputeAttackerToHitMods.java:474-510.
  it.each(['mm_implants', 'enh_mm_implants'])(
    '%s aims only through a direct neural interface',
    (ability) => {
      expect(change({ abilities: [ability] })).toBe(0);
      expect(
        change({ abilities: ['vdni', ability] }) -
          change({ abilities: ['vdni'] }),
      ).toBe(-1);
    },
  );
});
