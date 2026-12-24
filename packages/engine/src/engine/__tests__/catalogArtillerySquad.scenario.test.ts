/** The artillery tube of a battle armor squad, from the catalog. */
import {
  GameEventType,
  type IAmmoConsumedPayload,
  type IDamageAppliedPayload,
  type IHexAttackResolvedPayload,
} from '@/types/gameplay';
import {
  artilleryWeapon,
  shellOfShot,
} from '@/utils/gameplay/artillery/artilleryWeapons';
import { unitsInBlast } from '@/utils/gameplay/artillery/blastDamage';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';
import { physicalTypeAllowed } from '@/utils/gameplay/physicalTiming';

import { createMinimalGrid } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const CENTAUR = 'battlearmor/Centaur Battle Armor (Sqd4)';

const unit = ({ session }: ICatalogBattle, id = 'target') =>
  session.getSession().currentState.units[id];

const preview = (battle: ICatalogBattle, hex = unit(battle).position) =>
  previewHexAttack({
    session: battle.session.getSession(),
    grid: createMinimalGrid(20),
    attackerId: 'attacker',
    hex,
    targetKind: 'artillery',
    unitWeapons: battle.attacker.weapons,
  });

const shot = (battle: ICatalogBattle) =>
  preview(battle).weapons.find((weapon) => weapon.shot)?.shot;

describe('battle armor tube artillery', () => {
  it('fires one shell for the squad: 3 points for each trooper', () => {
    const battle = catalogBattle(CENTAUR, 10);
    // Gunnery 4 and direct artillery fire 4.
    expect(shot(battle)).toMatchObject({
      damage: 12,
      heat: 0,
      toHitNumber: 8,
    });
    battle.session.applyHexAttack({
      attackerId: 'attacker',
      hex: unit(battle).position,
      targetKind: 'artillery',
      weaponIds: [shot(battle)!.weaponId],
    });
    const { events } = battle.fire([], [6, 6]);
    const of = <Payload>(type: GameEventType) =>
      events
        .filter((event) => event.type === type)
        .map((event) => event.payload as Payload);
    expect(
      of<IHexAttackResolvedPayload>(GameEventType.HexAttackResolved),
    ).toEqual([expect.objectContaining({ hit: true, damage: 12 })]);
    expect(
      of<IDamageAppliedPayload>(GameEventType.DamageApplied)
        .filter(({ unitId }) => unitId === 'target')
        .reduce((sum, { damage }) => sum + damage, 0),
    ).toBe(12);
    // One of the eight shells of the unit file.
    const [spent] = of<IAmmoConsumedPayload>(GameEventType.AmmoConsumed);
    expect(spent).toMatchObject({ roundsConsumed: 1, roundsRemaining: 3 });
  });

  it('reaches one ring of hexes, with 2 points less for each trooper', () => {
    const battle = catalogBattle(CENTAUR, 10);
    const target = unit(battle);
    const shell = shellOfShot(
      artilleryWeapon('isbatubeartillery', undefined)!,
      12,
    );
    const at = (r: number) =>
      unitsInBlast(
        { target },
        shell,
        { q: target.position.q, r: target.position.r + r },
        createMinimalGrid(20),
      ).map(({ damage }) => damage);
    expect([at(0), at(1), at(2)]).toEqual([[12], [4], []]);
  });

  it('leaves no anti-Mek attack for the turn', () => {
    const battle = catalogBattle(
      'battlearmor/Grenadier II Battle Armor D(Sqd4)',
      10,
    );
    const mayAttackLegs = () =>
      physicalTypeAllowed(
        battle.session.getSession().currentState,
        unit(battle, 'attacker'),
        'leg-attack',
      );
    expect(mayAttackLegs()).toBe(true);
    battle.session.applyHexAttack({
      attackerId: 'attacker',
      hex: unit(battle).position,
      targetKind: 'artillery',
      weaponIds: [shot(battle)!.weaponId],
    });
    expect(mayAttackLegs()).toBe(false);
  });

  it('fires over the horizon up to two map sheets', () => {
    const battle = catalogBattle(CENTAUR, 20);
    const { turn } = battle.session.getSession().currentState;
    expect(shot(battle)).toMatchObject({ damage: 12, landsTurn: turn + 2 });
  });
});
