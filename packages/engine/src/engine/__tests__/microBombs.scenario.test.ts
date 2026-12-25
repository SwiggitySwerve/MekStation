/**
 * The bomb rack of a flying battle armor squad (MegaMek 48fcb2f64a1b,
 * ComputeToHitIsImpossible.java:1438-1455, ComputeToHit.java:1480-1490,
 * MicroBombHandler.java:75-170, AmmoType.java:14223-14244).
 */
import {
  GameEventType,
  GamePhase,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IGameSession,
  type IHexAttackDeclaredPayload,
  type IHexAttackResolvedPayload,
} from '@/types/gameplay';
import {
  declareHexAttack,
  previewHexAttack,
  type IHexAttackOrder,
} from '@/utils/gameplay/hexAttack';
import { resolveHexAttacks } from '@/utils/gameplay/hexAttackResolution';
import { hexDistance } from '@/utils/gameplay/hexMath';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const SYLPH = 'battlearmor/Sylph Battle Armor (Sqd4)';

const rackOf = ({ attacker }: ICatalogBattle) =>
  attacker.weapons.find(({ id }) => id.includes('microbomb'))!;
const squadIn = (session: IGameSession) => session.currentState.units.attacker;
const roundsLeft = (session: IGameSession) =>
  Object.values(squadIn(session).ammoState ?? {}).map(
    ({ remainingRounds }) => remainingRounds,
  );
const payloads = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events
    .filter((event) => event.type === type)
    .map(({ payload }) => payload as T);
const harmed = (session: IGameSession) =>
  payloads<IDamageAppliedPayload>(
    session.events,
    GameEventType.DamageApplied,
  ).map(({ unitId, damage }) => ({ unitId, damage }));

/** The squad and its enemy in one hex, or `distance` apart. */
const over = (distance = 0) => catalogBattle(SYLPH, distance);

const target = (
  battle: ICatalogBattle,
  order: Partial<IHexAttackOrder> = {},
): IHexAttackOrder => ({
  attackerId: 'attacker',
  hex: squadIn(battle.session.getSession()).position,
  targetKind: 'micro-bomb',
  weaponIds: [rackOf(battle).id],
  ...order,
});

const look = (battle: ICatalogBattle, order: Partial<IHexAttackOrder> = {}) =>
  previewHexAttack({
    session: battle.session.getSession(),
    grid: battle.session.getGrid(),
    ...target(battle, order),
    unitWeapons: battle.attacker.weapons,
  });

const declare = (
  battle: ICatalogBattle,
  order: Partial<IHexAttackOrder> = {},
): IGameSession =>
  declareHexAttack(
    battle.session.getSession(),
    target(battle, order),
    battle.attacker.weapons,
    battle.session.getGrid(),
  );

/** The bomb falls with these dice, one pair for every roll. */
const drop = (
  battle: ICatalogBattle,
  ...rolls: readonly (readonly [number, number])[]
): IGameSession => {
  const left = [...rolls];
  return resolveHexAttacks(
    declare(battle),
    () => {
      const [a, b] = left.shift() ?? [3, 4];
      return {
        dice: [a, b],
        total: a + b,
        isSnakeEyes: a + b === 2,
        isBoxcars: a + b === 12,
      };
    },
    battle.session.getGrid(),
  );
};

const fall = (session: IGameSession) =>
  payloads<IHexAttackResolvedPayload>(
    session.events,
    GameEventType.HexAttackResolved,
  )[0];

/** The squad lands in the next Movement phase. */
const land = (battle: ICatalogBattle): void => {
  const { session } = battle;
  do session.advancePhase();
  while (session.getSession().currentState.phase !== GamePhase.Movement);
  session.applyRuntimeMovementState('attacker', {
    source: 'altitude_control_action',
    vehicleAltitude: 0,
    altitudeControlStepCount: 1,
    altitudeControlMpCost: 1,
  });
  battle.nextWeaponPhase();
};

describe('the bomb rack of a Sylph squad', () => {
  it('is not fired at a unit like a gun', () => {
    const battle = over();
    const { events } = battle.fire([rackOf(battle).id], [6, 6]);
    const types = events.map(({ type }) => type);
    expect(types).toContain(GameEventType.AttackInvalid);
    expect(types).not.toContain(GameEventType.AttackResolved);
  });

  it('is dropped on gunnery alone', () => {
    const [declared] = payloads<IHexAttackDeclaredPayload>(
      declare(over()).events,
      GameEventType.HexAttackDeclared,
    );
    const [shot] = declared.weaponAttacks;
    expect(shot).toMatchObject({ damage: 10, heat: 0, toHitNumber: 4 });
    expect(shot.modifiers).toHaveLength(1);
  });

  it('harms who stands below by 10, once, and not the squad', () => {
    const battle = over();
    expect(roundsLeft(battle.session.getSession())).toContain(1);
    const after = drop(battle, [6, 6]);
    expect(fall(after)).toMatchObject({
      targetKind: 'micro-bomb',
      hit: true,
      damage: 10,
    });
    const hits = harmed(after);
    expect(hits.every(({ unitId }) => unitId === 'target')).toBe(true);
    expect(hits.reduce((sum, { damage }) => sum + damage, 0)).toBe(10);
    expect(roundsLeft(after)).not.toContain(1);
  });

  it('falls into a hex next to it after a miss', () => {
    const battle = over();
    const after = drop(battle, [1, 1]);
    const { hit, hex, landed } = fall(after);
    expect(hit).toBe(false);
    expect(hexDistance(hex, landed!)).toBe(1);
    expect(harmed(after)).toEqual([]);
    expect(roundsLeft(after)).not.toContain(1);
  });

  it('falls only on the hex below the squad', () => {
    const battle = over(1);
    const { q, r } = target(battle).hex;
    expect(look(battle, { hex: { q, r: r - 1 } }).blocked).toBe(
      'It drops its bomb only on its own hex',
    );
  });

  it('needs a squad that flies', () => {
    const battle = over();
    expect(look(battle).blocked).toBeUndefined();
    land(battle);
    expect(look(battle).blocked).toBe('It drops its bomb only in flight');
  });

  it('is the only weapon for it, and is good for nothing else', () => {
    const battle = over();
    const usable = look(battle).weapons.filter(({ shot }) => shot);
    expect(usable.map(({ weaponId }) => weaponId)).toEqual([rackOf(battle).id]);
    const other = battle.attacker.weapons.find(
      ({ id }) => id !== rackOf(battle).id,
    )!;
    expect(() => declare(battle, { weaponIds: [other.id] })).toThrow();
  });
});
