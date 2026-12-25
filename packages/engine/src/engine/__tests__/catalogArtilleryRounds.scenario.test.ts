/** The special rounds of the tube artillery, fired by a catalog 'Mech. */
import {
  type ArtilleryRound,
  GameEventType,
  type IAmmoConsumedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IHexAttackResolvedPayload,
  type IHexCoordinate,
  type IMinefieldChangedPayload,
} from '@/types/gameplay';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';

import { createMinimalGrid } from '../GameEngine.helpers';
import {
  catalogBattle,
  type ICatalogBattle,
  type ICatalogBattleSetting,
} from './catalogBattle';
import { tubeCarrier, type TubeGun } from './tubeCarrier';

const battleWith = (
  gun: TubeGun,
  round: string,
  setting: ICatalogBattleSetting = {},
  distance = 10,
) => catalogBattle(tubeCarrier(gun, round), distance, undefined, [], setting);

const targetHex = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.target.position;

function order(
  battle: ICatalogBattle,
  hex: IHexCoordinate,
  round?: ArtilleryRound,
) {
  const target = {
    attackerId: 'attacker',
    hex,
    targetKind: 'artillery' as const,
    ...(round && { round }),
  };
  const gun = previewHexAttack({
    session: battle.session.getSession(),
    grid: createMinimalGrid(20),
    ...target,
    unitWeapons: battle.attacker.weapons,
  }).weapons.find(({ shot }) => shot);
  if (!gun) throw new Error('no gun can fire that');
  battle.session.applyHexAttack({ ...target, weaponIds: [gun.weaponId] });
}

const of = <Payload>(events: readonly IGameEvent[], type: GameEventType) =>
  events
    .filter((event) => event.type === type)
    .map((event) => event.payload as Payload);

const shot = (events: readonly IGameEvent[]) =>
  of<IHexAttackResolvedPayload>(events, GameEventType.HexAttackResolved)[0];
const bin = (events: readonly IGameEvent[]) =>
  of<IAmmoConsumedPayload>(events, GameEventType.AmmoConsumed)[0]?.binId;
const damage = (events: readonly IGameEvent[]) =>
  of<IDamageAppliedPayload>(events, GameEventType.DamageApplied);
const mines = (events: readonly IGameEvent[]) =>
  of<IMinefieldChangedPayload>(events, GameEventType.MinefieldChanged);

// ArtilleryWeaponDistantFireHandler.java:459-468, MinefieldManager.java:190-222.
describe('FASCAM rounds', () => {
  it.each([
    ['Long Tom', 25],
    ['Sniper', 20],
    ['Thumper', 15],
  ] as const)(
    'of the %s lay mines of strength %d in the hex and hurt nobody',
    (gun, density) => {
      const battle = battleWith(gun, 'FASCAM');
      const hex = targetHex(battle);
      order(battle, hex, 'fascam');
      const { events } = battle.fire([], [6, 6]);

      expect(bin(events)).toMatch(/fascam/);
      expect(shot(events)).toMatchObject({
        hit: true,
        landed: hex,
        round: 'fascam',
        damage: 0,
      });
      expect(mines(events)).toEqual([
        expect.objectContaining({
          operation: 'add',
          hex,
          minefield: expect.objectContaining({ type: 'conventional', density }),
        }),
      ]);
      expect(damage(events)).toEqual([]);
    },
  );

  it('add to the mines already there, up to 30', () => {
    const battle = battleWith('Long Tom', 'FASCAM');
    const hex = targetHex(battle);
    order(battle, hex, 'fascam');
    battle.fire([], [6, 6]);
    battle.nextWeaponPhase();
    order(battle, hex, 'fascam');
    const { events } = battle.fire([], [6, 6]);
    expect(mines(events).at(-1)?.minefield?.density).toBe(30);
  });

  it('that miss lay their mines where the shell drifts', () => {
    const battle = battleWith('Sniper', 'FASCAM');
    const hex = targetHex(battle);
    order(battle, hex, 'fascam');
    const { events } = battle.fire([], [1, 2, 4]);
    const { landed, hit } = shot(events);
    expect(hit).toBe(false);
    expect(landed).not.toEqual(hex);
    expect(mines(events).map((change) => change.hex)).toEqual([landed]);
  });

  it('fired indirectly lay their mines in the turn they land', () => {
    const battle = battleWith('Thumper', 'FASCAM', {}, 20);
    const hex = targetHex(battle);
    order(battle, hex, 'fascam');
    const { events } = battle.fire([], []);
    expect(bin(events)).toMatch(/fascam/);
    expect(mines(events)).toEqual([]);
    battle.load([6, 6]);
    battle.nextWeaponPhase();
    battle.load([6, 6]);
    battle.nextWeaponPhase();
    const all = battle.session.getSession().events;
    expect(mines(all).map((change) => change.minefield?.density)).toEqual([15]);
  });

  it('stay in their bin on a standard order, and the other way round', () => {
    const standard = battleWith('Sniper', 'FASCAM');
    order(standard, targetHex(standard));
    const { events } = standard.fire([], [6, 6]);
    expect(bin(events)).not.toMatch(/fascam/);
    expect(mines(events)).toEqual([]);

    const without = battleWith('Sniper', 'Copperhead');
    expect(() => order(without, targetHex(without), 'fascam')).toThrow(
      'no gun can fire that',
    );
  });
});
