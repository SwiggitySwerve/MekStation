/**
 * Pop-up mines of battle armor (MegaMek 48fcb2f64a1b,
 * PopUpMineLauncherHandler.java:75-170, ComputeToHit.java:627-629,
 * ComputeToHitIsImpossible.java:1290-1299, :1849-1886, Entity.java:5158-5161).
 */
import {
  GameEventType,
  type IAttackDeclaredPayload,
  type IAttackResolvedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
} from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import {
  fireModeLabel,
  weaponFireModes,
} from '@/utils/gameplay/weaponAttackBuilder';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const SLOTH = 'battlearmor/Sloth Battle Armor (Sqd4)';
const TANK = 'vehicles/Manticore Heavy Tank';

const mines = ({ attacker }: ICatalogBattle) =>
  attacker.weapons.find(({ name }) => name === 'Pop-up Mine')!;
const lasers = ({ attacker }: ICatalogBattle) =>
  attacker.weapons.filter(({ name }) => name !== 'Pop-up Mine');
const now = ({ session, attacker, target }: ICatalogBattle) => {
  const { units } = session.getSession().currentState;
  return { squad: units[attacker.id], target: units[target.id] };
};
const minesLeft = (battle: ICatalogBattle) =>
  Object.values(now(battle).squad.ammoState ?? {}).map(
    (bin) => bin.remainingRounds,
  );
const payloads = <T>(events: readonly IGameEvent[], type: GameEventType) =>
  events
    .filter((event) => event.type === type)
    .map(({ payload }) => payload as T);
const shotOf = (events: readonly IGameEvent[]) =>
  payloads<IAttackResolvedPayload>(events, GameEventType.AttackResolved)[0];

describe('pop-up mines of a Sloth squad', () => {
  it('lays one mine per trooper of the squad, up to six in one turn', () => {
    const battle = catalogBattle(SLOTH, 0);
    expect(minesLeft(battle)).toEqual([4]);
    const { id, name } = mines(battle);
    const offered = weaponFireModes(id, name, now(battle).squad);
    expect(offered.map((mode) => fireModeLabel(mode, id, name))).toEqual([
      '1 Mine',
      '2 Mines',
      '3 Mines',
      '4 Mines',
    ]);
  });

  it('hits on its own number, not on gunnery', () => {
    const battle = catalogBattle(SLOTH, 0);
    const { events } = battle.fire([mines(battle).id], [6, 6]);
    const [declared] = payloads<IAttackDeclaredPayload>(
      events,
      GameEventType.AttackDeclared,
    );
    expect(
      declared.modifiers.filter(({ source }) => source === 'base'),
    ).toEqual([expect.objectContaining({ name: 'Pop-up Mine', value: 8 })]);
  });

  it("strikes a 'Mech's center torso and rolls once more for a critical", () => {
    const battle = catalogBattle(SLOTH, 0);
    const before = now(battle).target.armor.center_torso;
    // The attack, then the critical roll: 8 is one critical slot.
    const { events, diceDrawn } = battle.fire(
      [mines(battle).id],
      // Each die of the critical is the first of a pair.
      [6, 6, 4, 4, 4, 4, 1, 1, 1, 1],
    );
    expect(shotOf(events)).toMatchObject({
      hit: true,
      damage: 4,
      location: 'center_torso',
    });
    expect(now(battle).target.armor.center_torso).toBe(before - 4);
    expect(
      payloads(events, GameEventType.CriticalHitResolved),
    ).not.toHaveLength(0);
    expect(diceDrawn).toBeGreaterThanOrEqual(6);
    expect(minesLeft(battle)).toEqual([3]);
  });

  it('lays the number chosen; the cluster table says how many go off', () => {
    const battle = catalogBattle(SLOTH, 0);
    const { id } = mines(battle);
    // Double sixes on the table: all four, each with a critical roll of 2.
    const { events } = battle.fire([id], [6, 6, 6, 6, 1, 1, 1, 1, 1, 1, 1, 1], {
      [id]: 'Burst4',
    });
    expect(shotOf(events).damage).toBe(16);
    expect(shotOf(events).hitGroups).toEqual(
      Array.from({ length: 4 }, () => ({
        damage: 4,
        location: 'center_torso',
      })),
    );
    expect(minesLeft(battle)).toEqual([0]);

    // The recorded battle folds to the same board.
    const { events: all, id: gameId } = battle.session.getSession();
    const replayed = deriveState(gameId, all);
    expect(replayed.units.target.armor).toEqual(now(battle).target.armor);
  });

  it("strikes a vehicle's front without a motive roll", () => {
    const battle = catalogBattle(SLOTH, 0, TANK);
    const { events } = battle.fire([mines(battle).id], [6, 6, 1, 1]);
    expect(shotOf(events)).toMatchObject({ damage: 4, location: 'Front' });
    expect(
      payloads<IDamageAppliedPayload>(events, GameEventType.DamageApplied),
    ).toEqual([expect.objectContaining({ damage: 4, location: 'Front' })]);
    expect(payloads(events, GameEventType.MotiveDamaged)).toEqual([]);
  });

  it('rolls for a critical on a vehicle whose armor holds', () => {
    const battle = catalogBattle(SLOTH, 0, TANK);
    const { events } = battle.fire([mines(battle).id], [6, 6, 6, 5]);
    expect(
      payloads(events, GameEventType.CriticalHitResolved),
    ).not.toHaveLength(0);
  });

  it('goes off at no infantry and no battle armor', () => {
    const battle = catalogBattle(SLOTH, 0, SLOTH);
    const { events } = battle.fire([mines(battle).id], [6, 6]);
    expect(payloads(events, GameEventType.AttackResolved)).toEqual([]);
    expect(minesLeft(battle)).toEqual([4]);
  });

  it('is fired alone', () => {
    const minesFirst = catalogBattle(SLOTH, 0);
    const first = minesFirst.fire(
      [mines(minesFirst).id, lasers(minesFirst)[0].id],
      [6, 6, 1, 1],
    );
    const fired = (events: readonly IGameEvent[]) =>
      payloads<IAttackResolvedPayload>(
        events,
        GameEventType.AttackResolved,
      ).map(({ weaponId }) => weaponId);
    expect(fired(first.events)).toEqual([mines(minesFirst).id]);

    const laserFirst = catalogBattle(SLOTH, 0);
    const second = laserFirst.fire(
      [lasers(laserFirst)[0].id, mines(laserFirst).id],
      [6, 6],
    );
    expect(fired(second.events)).toEqual([lasers(laserFirst)[0].id]);
  });
});
