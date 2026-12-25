import type { IWeaponStatus } from '@/types/gameplay';

/** Published platoons and battle armor squads shoot, are shot at and die. */
import {
  GameEventType,
  GameSide,
  GameStatus,
  type IAttackDeclaredPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { weaponImpactForStatus } from '@/utils/gameplay/combatProjection.weaponOptions';
import { DEFAULT_COMPONENT_DAMAGE } from '@/utils/gameplay/componentDamage';
import { rollTrooper } from '@/utils/gameplay/gameSessionSmallUnitResolution';
import { deriveState } from '@/utils/gameplay/gameState';
import { calculateKickDamage } from '@/utils/gameplay/physicalAttacks/damage';
import { calculateKickToHit } from '@/utils/gameplay/physicalAttacks/toHitBasic';

import { GameEngine } from '../GameEngine';
import {
  adapted,
  catalogBattle,
  pilot,
  type ICatalogBattle,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const PLATOON = 'infantry/foot-platoon-rifle';
const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';

const unit = ({ session }: ICatalogBattle, id: 'attacker' | 'target') =>
  session.getSession().currentState.units[id];

/** Damage of every recorded hit, by the weapon's place in the salvo. */
const hits = (events: readonly IGameEvent[]) =>
  events.flatMap(({ type, payload }) =>
    type === GameEventType.AttackResolved && 'hit' in payload && payload.hit
      ? [(payload as { damage?: number }).damage]
      : [],
  );

/** Fires every weapon whose id contains `name`, each attack rolling 12. */
function fire(battle: ICatalogBattle, name: string, dice: readonly number[]) {
  const ids = (battle.attacker.weapons ?? [])
    .map(({ id }) => id)
    .filter((id) => id.includes(name));
  expect(ids).toHaveLength(1);
  return battle.fire(ids, [6, 6, ...dice]).events;
}

describe('a platoon in open ground', () => {
  it.each([
    // A tenth of the damage rounded up (medium laser, AC/20), a fifth for
    // missiles; doubled in the open (TWDamageManager.java:2511-2561).
    ['medium-laser-1', 2],
    ['ac-20', 4],
    ['lrm-20', 8],
    ['srm-6', 6],
  ])('loses its troopers to %s', (weapon, casualties) => {
    const battle = catalogBattle(ATLAS, 3, PLATOON);
    const events = fire(battle, weapon, []);
    expect(hits(events)).toEqual([casualties]);
    const target = unit(battle, 'target');
    expect(target.structure.platoon).toBe(28 - casualties);
    expect(target.combatState).toMatchObject({
      kind: 'platoon',
      state: { survivingTroopers: 28 - casualties, destroyed: false },
    });
    expect(events.some(({ type }) => type === GameEventType.PSRTriggered)).toBe(
      false,
    );
  });

  it('loses half as many in heavy woods', () => {
    const battle = catalogBattle(ATLAS, 3, PLATOON, [], {
      woods: Array.from({ length: 41 }, (_, i) => ({ q: 0, r: i - 20 })).filter(
        ({ r }) => r === -5,
      ),
    });
    const { position } = unit(battle, 'target');
    const inWoods = position.r === -5;
    const events = fire(battle, 'ac-20', []);
    expect(hits(events)).toEqual([inWoods ? 2 : 4]);
  });
});

it('a platoon fires by its surviving troopers in groups of 2', () => {
  const battle = catalogBattle(PLATOON, 1);
  // 28 rifles, a cluster roll of 7: 17 hit for 0.52 each.
  const events = fire(battle, 'rifle', [3, 4]);
  const groups = events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => (payload as { damage: number }).damage);
  expect(groups).toEqual([2, 2, 2, 2, 1]);
});

it('previews what a hit does on average', () => {
  const status = {
    id: 'ac-20',
    name: 'AC/20',
    damage: 20,
    heat: 7,
    ranges: { short: 3, medium: 6, long: 9 },
  } as IWeaponStatus;
  const guns = catalogBattle(ATLAS, 3, PLATOON);
  expect(weaponImpactForStatus(status, 3, unit(guns, 'target')).damage).toBe(4);

  const rifles = catalogBattle(PLATOON, 1);
  const [{ id }] = rifles.attacker.weapons ?? [];
  expect(
    weaponImpactForStatus(
      { ...status, id, damage: 15 },
      1,
      unit(rifles, 'target'),
      unit(rifles, 'attacker'),
    ).damage,
  ).toBe(9);
});

it('a squad fires a launcher from its own rounds', () => {
  const battle = catalogBattle(SQUAD, 3);
  const [bin] = Object.values(unit(battle, 'attacker').ammoState ?? {});
  expect(bin.remainingRounds).toBe(2);
  const events = fire(battle, 'srm2', [3, 4, 3, 4]);
  expect(hits(events)[0]).toBeGreaterThan(0);
  expect(unit(battle, 'attacker').ammoState?.[bin.binId].remainingRounds).toBe(
    1,
  );
});

it('rolls again for a trooper who is dead or never was', () => {
  // MegaMek 48fcb2f64 BattleArmor.java:635-648.
  const rolls = [6, 2, 3];
  expect(
    rollTrooper(['trooper_1', 'trooper_3'], () => rolls.shift() ?? 1),
  ).toBe('trooper_3');
  expect(rolls).toEqual([]);
});

it('a squad loses the trooper hit past his armor, and no one else', () => {
  const battle = catalogBattle(ATLAS, 3, SQUAD);
  const events = fire(battle, 'ac-20', [4]);
  expect(
    events
      .filter(({ type }) => type === GameEventType.TrooperKilled)
      .map(({ payload }) => payload),
  ).toEqual([{ unitId: 'target', trooperIndex: 3, survivingTroopers: 4 }]);
  const { armor, structure, combatState } = unit(battle, 'target');
  expect(armor).toMatchObject({ trooper_3: 10, trooper_4: 0, trooper_5: 10 });
  expect(structure).toMatchObject({ trooper_3: 1, trooper_4: 0 });
  expect(
    combatState?.kind === 'squad' && combatState.state.troopers[3],
  ).toEqual({ alive: false, armorRemaining: 0, equipmentDestroyed: [] });
});

it('records, with its heat, a shot at a squad the same volley wiped out', () => {
  const battle = catalogBattle(ATLAS, 3, SQUAD);
  const weaponId = (name: string) =>
    battle.attacker.weapons!.find(({ id }) => id.includes(name))!.id;
  const cannon = weaponId('ac-20');
  for (let turn = 0; turn < 4; turn++) {
    battle.fire([cannon], [6, 6]);
    battle.nextWeaponPhase();
  }
  const { events } = battle.fire(
    // The cannon resolves first and kills the last trooper.
    [cannon, weaponId('medium-laser-1')],
    [6, 6, 6, 6],
  );
  expect(unit(battle, 'target').destroyed).toBe(true);
  expect(
    events
      .filter(({ type }) => type === GameEventType.AttackResolved)
      .map(({ payload }) => (payload as { heat?: number }).heat)
      .sort(),
  ).toEqual([3, 7]);
  expect(
    events.filter(({ type }) => type === GameEventType.UnitDestroyed),
  ).toHaveLength(1);
});

it.each([PLATOON, SQUAD])('%s cannot eject', (small) => {
  const battle = catalogBattle(small, 3);
  battle.session.ejectUnit('attacker');
  expect(unit(battle, 'attacker').hasEjected).toBeFalsy();
  battle.session.ejectUnit('target');
  expect(unit(battle, 'target').hasEjected).toBe(true);
});

it('a platoon in the hex of a BattleMech is stomped for a tenth of the kick', () => {
  const attacker = adapted(ATLAS, GameSide.Player, 'attacker');
  const kick = {
    attackerTonnage: 100,
    pilotingSkill: 5,
    componentDamage: attacker.componentDamage ?? DEFAULT_COMPONENT_DAMAGE,
    attackType: 'kick' as const,
    limb: 'leftLeg' as const,
    targetDistance: 0,
  };
  const platoon = { ...kick, targetUnitType: 'Infantry' };
  // Piloting 5, a kick's -2, stomping +3 (KickAttackAction.java:309-313).
  expect(calculateKickToHit(platoon).finalToHit).toBe(6);
  expect(calculateKickDamage(platoon)).toBe(2);
  // A vehicle in the same hex is kicked like one in the next hex.
  const vehicle = calculateKickToHit({ ...kick, targetUnitType: 'Vehicle' });
  expect(vehicle).toMatchObject({ allowed: true, finalToHit: 3 });
  expect(
    calculateKickDamage({ ...platoon, targetUnitType: 'BattleArmor' }),
  ).toBe(20);
});

describe('played to a result', () => {
  it.each([
    [ATLAS, PLATOON],
    [PLATOON, ATLAS],
    [ATLAS, SQUAD],
    [SQUAD, PLATOON],
    [PLATOON, PLATOON],
    [SQUAD, SQUAD],
  ])('%s against %s', (player, opponent) => {
    const session = new GameEngine({
      seed: 11,
      mapRadius: 6,
      turnLimit: 40,
    }).runToCompletion(
      [adapted(player, GameSide.Player, 'player')],
      [adapted(opponent, GameSide.Opponent, 'opponent')],
      [pilot('player', GameSide.Player), pilot('opponent', GameSide.Opponent)],
    );
    const types = new Set(session.events.map(({ type }) => type));
    process.stdout
      .write(`${player} ${opponent} ${session.currentState.turn} ${JSON.stringify(session.currentState.result)} ${session.events.filter((e) => e.type === GameEventType.PhysicalAttackDeclared).length}
`);
    expect(session.currentState.status).toBe(GameStatus.Completed);
    expect(types).toContain(GameEventType.DamageApplied);
    // The log alone rebuilds the end of the battle.
    expect(
      deriveState(
        session.id,
        JSON.parse(JSON.stringify(session.events)) as IGameEvent[],
      ),
    ).toEqual(session.currentState);
  });
});

it.each<[string, number, Record<string, number>]>([
  // A medium laser is at short range 3, medium 5 and long 8.
  ['Achileus Light Battle Armor (WoB)(Sqd4)', 3, { 'Stealth Armor': 1 }],
  ['Achileus Light Battle Armor (WoB)(Sqd4)', 8, { 'Stealth Armor': 3 }],
  ['Aerie PA(L) (Salvage)(Sqd4)', 3, { 'Stealth Armor': 1 }],
  ['Cavalier II Battle Armor [Flamer](Sqd4)', 3, {}],
  ['Cavalier II Battle Armor [Flamer](Sqd4)', 5, { 'Stealth Armor': 1 }],
  ['Hauberk Battle Armor Commando(Sqd4)', 5, { 'Mimetic Armor': 3 }],
  [
    'Angerona Scout Suit (Recon)(Sqd4)',
    5,
    { 'Stealth Armor': 2, 'Camo System': 2 },
  ],
  ['Elemental Battle Armor [Laser](Sqd5)', 5, {}],
])('%s standing %i hexes away is hidden by %j', (squad, distance, hidden) => {
  const battle = catalogBattle(ATLAS, distance, `battlearmor/${squad}`);
  battle.nextWeaponPhase();
  expect(unit(battle, 'target').hexesMovedThisTurn).toBe(0);
  const declared = fire(battle, 'medium-laser-1', []).find(
    ({ type }) => type === GameEventType.AttackDeclared,
  )?.payload as IAttackDeclaredPayload;
  const names = ['Stealth Armor', 'Mimetic Armor', 'Camo System'];
  expect(
    Object.fromEntries(
      declared.modifiers
        .filter(({ name }) => names.includes(name))
        .map(({ name, value }) => [name, value]),
    ),
  ).toEqual(hidden);
});
