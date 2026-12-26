/**
 * Ammunition of a location that is gone or breached. MegaMek destroys every
 * mount of a lost location, ammunition too, so nothing draws from it, dumps it
 * or sets it off (48fcb2f64a1b Mounted.java:986-991, Entity.java:13871-13943).
 */
import { deriveUnitCombatDeltas } from '@/lib/battle-session/outcome/combatOutcome';
import { GameEventType, type IAmmoConsumedPayload } from '@/types/gameplay';
import { ammoFeedOrders } from '@/utils/gameplay/ammoFeedChoice';
import { selectHeatExplosionBin } from '@/utils/gameplay/ammoTracking/explosions';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { createDamageAppliedEvent } from '@/utils/gameplay/gameEvents';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';
import { recordEvent } from './recordEvent';

/** An LRM 20 in each side torso, with two bins beside each. */
const ARCHER = 'battlemechs/1-age-of-war/standard/Archer ARC-2R';
const RIGHT_LRM = 'archer-arc-2r-lrm-20-2';

const unit = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.attacker;

function loseLocation(battle: ICatalogBattle, location: string): void {
  recordEvent(battle.session, (game, sequence) =>
    createDamageAppliedEvent({
      gameId: game.id,
      sequence,
      turn: game.currentState.turn,
      unitId: 'attacker',
      location,
      damage: 40,
      armorRemaining: 0,
      structureRemaining: 0,
      locationDestroyed: true,
    }),
  );
}

function breach(battle: ICatalogBattle, location: string): void {
  recordEvent(battle.session, (game, sequence) => ({
    ...createEventBase(
      game.id,
      sequence,
      GameEventType.LocationBreached,
      game.currentState.turn,
      game.currentState.phase,
      'attacker',
    ),
    payload: { unitId: 'attacker', location },
  }));
}

const drawnFrom = (
  battle: ICatalogBattle,
  weaponIds: readonly string[],
): readonly string[] =>
  battle
    .fire(weaponIds, [6, 6])
    .events.filter(({ type }) => type === GameEventType.AmmoConsumed)
    .map(({ payload }) => (payload as IAmmoConsumedPayload).binId);

const usableLocations = (battle: ICatalogBattle) =>
  Object.values(usableAmmo(unit(battle)) ?? {})
    .filter(({ remainingRounds }) => remainingRounds > 0)
    .map(({ location }) => location);

describe.each([
  ['destroyed', loseLocation],
  ['breached', breach],
] as const)('ammunition of a %s location', (_, lose) => {
  it('feeds no weapon', () => {
    const whole = catalogBattle(ARCHER, 10);
    expect(drawnFrom(whole, [RIGHT_LRM])).toEqual(['left_torso-5-ammo-lrm-20']);

    const battle = catalogBattle(ARCHER, 10);
    lose(battle, 'left_torso');
    expect(usableLocations(battle)).toEqual(['right_torso', 'right_torso']);
    expect(drawnFrom(battle, [RIGHT_LRM])).toEqual([
      'right_torso-5-ammo-lrm-20',
    ]);
  });

  it('leaves the weapon empty when it was the last', () => {
    const battle = catalogBattle(ARCHER, 10);
    lose(battle, 'left_torso');
    lose(battle, 'right_torso');
    expect(usableLocations(battle)).toEqual([]);
    // The bins are still there, so the launcher is out of rounds, not free of them.
    expect(Object.keys(usableAmmo(unit(battle)) ?? {})).toHaveLength(4);
  });

  it('is offered neither as a feed nor for dumping', () => {
    const offered = (lost: boolean) => {
      const battle = catalogBattle(ARCHER, 10);
      if (lost) lose(battle, 'left_torso');
      // The opponent holds fire, so the attacker is the unit that acts.
      battle.session.applyVolley('target', []);
      const dumps = equipmentOrders(
        battle.session.getSession(),
        'attacker',
      ).filter(({ weaponId }) => weaponId?.startsWith('dump-ammo:'));
      return {
        feeds: ammoFeedOrders(unit(battle), []).length,
        dumps: dumps.map(({ weaponId }) => weaponId),
      };
    };
    const right = [
      'dump-ammo:right_torso-5-ammo-lrm-20',
      'dump-ammo:right_torso-6-ammo-lrm-20',
    ];
    // Each launcher may draw from the other torso while that is there.
    expect(offered(false)).toEqual({
      feeds: 2,
      dumps: [
        'dump-ammo:left_torso-5-ammo-lrm-20',
        'dump-ammo:left_torso-6-ammo-lrm-20',
        ...right,
      ],
    });
    expect(offered(true)).toEqual({ feeds: 0, dumps: right });
  });

  it('does not explode from heat', () => {
    const battle = catalogBattle(ARCHER, 10);
    lose(battle, 'left_torso');
    expect(
      selectHeatExplosionBin(
        Object.values(usableAmmo(unit(battle)) ?? {}),
        () => 20,
      )?.location,
    ).toBe('right_torso');
  });

  it('is not left over after the battle', () => {
    const battle = catalogBattle(ARCHER, 10);
    lose(battle, 'left_torso');
    const session = battle.session.getSession();
    const delta = deriveUnitCombatDeltas(session).find(
      ({ unitId }) => unitId === 'attacker',
    );
    expect(delta?.ammoRemaining).toEqual({
      'left_torso-5-ammo-lrm-20': 0,
      'left_torso-6-ammo-lrm-20': 0,
      'right_torso-5-ammo-lrm-20': 6,
      'right_torso-6-ammo-lrm-20': 6,
    });
  });
});
