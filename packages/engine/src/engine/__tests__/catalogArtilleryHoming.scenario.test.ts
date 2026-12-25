/** Homing Arrow IV from the catalog: TAG marks, the round follows. */
import {
  GameEventType,
  GamePhase,
  GameSide,
  type IAmmoConsumedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameSession,
  type IHexAttackResolvedPayload,
  type IHexCoordinate,
} from '@/types/gameplay';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';

import { createMinimalGrid } from '../GameEngine.helpers';
import {
  adapted,
  catalogBattle,
  type CatalogUnitFile,
  type ICatalogBattle,
  type ICatalogBattleSetting,
  readCatalogUnit,
} from './catalogBattle';

/** One Arrow IV launcher with standard and homing rounds. */
const ATLAS_C3 = 'battlemechs/3-succession-wars/experimental/Atlas C 3';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** A C3 master is a TAG that reaches 15 hexes. */
const TAGGER = 'battlemechs/4-clan-invasion/advanced/Atlas AS7-CM';

const unit = ({ session }: ICatalogBattle, id = 'target') =>
  session.getSession().currentState.units[id];

function options(
  battle: ICatalogBattle,
  hex: IHexCoordinate,
  homing: true | undefined,
) {
  return previewHexAttack({
    session: battle.session.getSession(),
    grid: createMinimalGrid(20),
    attackerId: 'attacker',
    hex,
    targetKind: 'artillery',
    ...(homing && { homing }),
    unitWeapons: battle.attacker.weapons,
  }).weapons;
}

function order(
  battle: ICatalogBattle,
  hex: IHexCoordinate,
  homing?: true,
  homingTargetId?: string,
) {
  battle.session.applyHexAttack({
    attackerId: 'attacker',
    hex,
    targetKind: 'artillery',
    weaponIds: [
      options(battle, hex, homing).find(({ shot }) => shot)!.weaponId,
    ],
    ...(homing && { homing }),
    ...(homingTargetId && { homingTargetId }),
  });
}

/** The friend shoots its TAG at the target, then the phase ends. */
function tagAndResolve(battle: ICatalogBattle, dice: readonly number[]) {
  const { session } = battle;
  const from = session.getSession().events.length;
  const tag = adapted(TAGGER, GameSide.Player, 'friend').weapons.find(
    ({ name }) => /C3 Master/.test(name),
  )!;
  session.applyAttack('friend', 'target', [tag.id]);
  battle.load(dice);
  session.advancePhase();
  return session.getSession().events.slice(from);
}

/** TAG marks the unit, by no gun of these battles. */
function tagMark(
  log: IGameSession,
  targetId: string,
  attackerId = 'friend',
): IGameEvent {
  const { turn } = log.currentState;
  return {
    ...createEventBase(
      log.id,
      log.events.length,
      GameEventType.DesignatorMarkerApplied,
      turn,
      GamePhase.WeaponAttack,
      attackerId,
    ),
    payload: {
      attackerId,
      targetId,
      weaponId: 'tag',
      marker: 'tag',
      persistent: false,
      turn,
    },
  };
}

const of = <Payload>(events: readonly IGameEvent[], type: GameEventType) =>
  events
    .filter((event) => event.type === type)
    .map((event) => event.payload as Payload);

const shots = (events: readonly IGameEvent[]) =>
  of<IHexAttackResolvedPayload>(events, GameEventType.HexAttackResolved);

const damageTo = (events: readonly IGameEvent[], unitId: string) =>
  of<IDamageAppliedPayload>(events, GameEventType.DamageApplied)
    .filter((hit) => hit.unitId === unitId)
    .reduce((sum, hit) => sum + hit.damage, 0);

const near = (setting: ICatalogBattleSetting = {}) =>
  catalogBattle(ATLAS_C3, 10, undefined, [], { friend: TAGGER, ...setting });

describe('homing Arrow IV', () => {
  it('needs a 4 at any range and draws only homing rounds', () => {
    const battle = near();
    const hex = unit(battle).position;
    expect(options(battle, hex, true).find(({ shot }) => shot)?.shot).toEqual(
      expect.objectContaining({ toHitNumber: 4, homing: true }),
    );
    order(battle, hex, true);
    const events = tagAndResolve(battle, [6, 6, 2, 2]);
    const [drawn] = of<IAmmoConsumedPayload>(
      events,
      GameEventType.AmmoConsumed,
    );
    expect(drawn.binId).toMatch(/homing/i);
  });

  it('draws no homing round for a standard shot', () => {
    const battle = near();
    order(battle, unit(battle).position);
    const { events } = battle.fire([], []);
    const [drawn] = of<IAmmoConsumedPayload>(
      events,
      GameEventType.AmmoConsumed,
    );
    expect(drawn.binId).not.toMatch(/homing/i);
  });

  it('follows the mark to another hex and does all its damage in one group', () => {
    const battle = near();
    const { position } = unit(battle);
    // Eight hexes to the side of the target.
    const hex = { q: position.q - 8, r: position.r + 8 };
    order(battle, hex, true);
    const events = tagAndResolve(battle, [6, 6, 2, 2, 3, 4]);
    expect(shots(events)).toEqual([
      expect.objectContaining({
        hit: true,
        toHitNumber: 4,
        homing: { targetId: 'target' },
        landed: hex,
        heat: 10,
        shotsFired: 1,
      }),
    ]);
    const hits = of<IDamageAppliedPayload>(events, GameEventType.DamageApplied);
    expect(hits.map((hit) => [hit.unitId, hit.damage])).toEqual([
      ['target', 20],
    ]);
  });

  it('does nothing without a mark, or with one nine hexes away', () => {
    const unmarked = near();
    order(unmarked, unit(unmarked).position, true);
    const missedTag = tagAndResolve(unmarked, [1, 1, 6, 6]);
    expect(shots(missedTag)).toEqual([
      expect.objectContaining({ hit: false, homing: {}, heat: 10 }),
    ]);
    expect(shots(missedTag)[0]).not.toHaveProperty('landed');
    expect(damageTo(missedTag, 'target')).toBe(0);

    const far = near();
    const { position } = unit(far);
    order(far, { q: position.q - 9, r: position.r + 9 }, true);
    const events = tagAndResolve(far, [6, 6, 6, 6]);
    expect(unit(far).tagDesignated).toBe(true);
    expect(shots(events)[0]).toMatchObject({ hit: false, homing: {} });
  });

  it('splashes 5 on the aimed hex; a missed target there takes it too', () => {
    const battle = near();
    const hex = unit(battle).position;
    order(battle, hex, true);
    const events = tagAndResolve(battle, [6, 6, 1, 2]);
    expect(shots(events)[0]).toMatchObject({ hit: false, landed: hex });
    expect(damageTo(events, 'target')).toBe(5);

    const other = near({ foe: ATLAS });
    const aimed = unit(other, 'foe').position;
    order(other, aimed, true);
    const second = tagAndResolve(other, [6, 6, 6, 6]);
    expect(damageTo(second, 'target')).toBe(20);
    expect(damageTo(second, 'foe')).toBe(5);
  });

  // ArtilleryWeaponDistantHomingHandler.java:460-476 asks the player.
  it.each([
    ['nothing chosen', undefined, 'target'],
    ['the farther unit chosen', 'foe', 'foe'],
    ['a chosen unit that has no mark', 'foe', 'target', true],
  ])(
    'with two marks near and %s',
    (_, chosen, followed, onlyTheTarget = false) => {
      const battle = near({ foe: ATLAS });
      const { session } = battle;
      const hex = unit(battle).position;
      order(battle, hex, true, chosen);
      for (const id of onlyTheTarget ? ['target'] : ['target', 'foe']) {
        const log = session.getSession();
        session.appendEvent(tagMark(log, id));
      }
      battle.load([6, 6]);
      const from = session.getSession().events.length;
      session.advancePhase();
      expect(shots(session.getSession().events.slice(from))).toEqual([
        expect.objectContaining({ hit: true, homing: { targetId: followed } }),
      ]);
    },
  );

  // ArtilleryWeaponDistantHomingHandler.java:387-392.
  it.each([
    ['ignores the mark of another side', ['foe'], {}],
    [
      'follows a mark that its own side adds to it',
      ['foe', 'friend'],
      { targetId: 'target' },
    ],
  ])('%s', (_, taggers, homing) => {
    const battle = near({ foe: ATLAS });
    const { session } = battle;
    order(battle, unit(battle).position, true);
    for (const tagger of taggers)
      session.appendEvent(tagMark(session.getSession(), 'target', tagger));
    battle.load([6, 6]);
    const from = session.getSession().events.length;
    session.advancePhase();
    expect(shots(session.getSession().events.slice(from))).toEqual([
      expect.objectContaining({ homing }),
    ]);
    session.advancePhase();
    session.advancePhase();
    session.advancePhase();
    expect(unit(battle).taggedBy).toBeUndefined();
  });

  it('refuses to follow a friend or a stranger', () => {
    for (const id of ['friend', 'attacker', 'nobody']) {
      const battle = near();
      expect(() => order(battle, unit(battle).position, true, id)).toThrow(
        /enemy/,
      );
    }
  });

  it('in fog it answers alike for an enemy out of sight and for none', () => {
    const answer = (chosen: string, fogOfWar: boolean) => {
      // A hill stands in front of the foe, not of the target.
      const battle = near({
        foe: ATLAS,
        fogOfWar,
        hills: [{ q: -1, r: -4, level: 5 }],
      });
      try {
        order(battle, unit(battle).position, true, chosen);
        return 'accepted';
      } catch (error) {
        return (error as Error).message;
      }
    };
    expect(answer('target', true)).toBe('accepted');
    expect(answer('foe', false)).toBe('accepted');
    expect(answer('foe', true)).toBe(answer('nobody', true));
    expect(answer('nobody', true)).toMatch(/enemy/);
  });

  it('fired indirectly it waits for the TAG of the turn it lands', () => {
    const battle = catalogBattle(ATLAS_C3, 20);
    const { session } = battle;
    const { turn } = session.getSession().currentState;
    order(battle, unit(battle).position, true);
    session.advancePhase();
    battle.nextWeaponPhase();
    battle.nextWeaponPhase();
    expect(session.getSession().currentState.turn).toBe(turn + 2);
    // The movement phase before it left the round in the air.
    expect(shots(session.getSession().events)).toEqual([]);
    const { events } = battle.fire([], [5, 5]);
    expect(shots(events)).toEqual([
      expect.objectContaining({
        firedTurn: turn,
        homing: {},
        heat: 0,
        shotsFired: 0,
      }),
    ]);
    expect(session.getSession().currentState.phase).not.toBe(
      GamePhase.WeaponAttack,
    );
  });
});

/** One tube gun with a ton of standard and a ton of Copperhead rounds. */
function tubeCarrier(gun: 'Long Tom' | 'Sniper' | 'Thumper'): CatalogUnitFile {
  const file = JSON.stringify(
    readCatalogUnit(
      'battlemechs/3-succession-wars/experimental/Orion ON1-K (Muller)',
    ),
  )
    .replace('"ISSniperAmmo"', `"Copperhead ${gun} Ammo"`)
    .replaceAll('"ISSniper', `"IS${gun.replace(' ', '')}`)
    .replaceAll(
      '"sniper"',
      `"is${gun.toLowerCase().replace(' ', '')}-registry"`,
    );
  return JSON.parse(file) as CatalogUnitFile;
}

// ArtilleryWeaponDistantHomingHandler.java: 10 less than the standard shell.
describe.each([
  ['Long Tom', 15],
  ['Sniper', 10],
  ['Thumper', 5],
] as const)('a Copperhead round of the %s', (gun, damage) => {
  const carrier = tubeCarrier(gun);
  const battle = (setting: ICatalogBattleSetting = {}) =>
    catalogBattle(carrier, 10, undefined, [], { friend: TAGGER, ...setting });

  it(`follows the mark and does ${damage}, others in the hex take 5`, () => {
    const fight = battle({ foe: ATLAS });
    const aimed = unit(fight, 'foe').position;
    order(fight, aimed, true);
    const events = tagAndResolve(fight, [6, 6, 2, 2, 3, 4]);
    const [drawn] = of<IAmmoConsumedPayload>(
      events,
      GameEventType.AmmoConsumed,
    );
    expect(drawn.binId).toMatch(/copperhead/i);
    expect(shots(events)).toEqual([
      expect.objectContaining({
        hit: true,
        toHitNumber: 4,
        homing: { targetId: 'target' },
        damage,
      }),
    ]);
    expect(damageTo(events, 'target')).toBe(damage);
    expect(damageTo(events, 'foe')).toBe(5);
  });

  it('is not drawn by a standard order, which keeps its damage', () => {
    const fight = battle();
    const { position } = unit(fight);
    const shot = options(fight, position, undefined).find((one) => one.shot);
    expect(shot?.shot?.damage).toBe(damage + 10);
    order(fight, position);
    const { events } = fight.fire([], []);
    const [drawn] = of<IAmmoConsumedPayload>(
      events,
      GameEventType.AmmoConsumed,
    );
    expect(drawn.binId).not.toMatch(/copperhead/i);
  });
});
