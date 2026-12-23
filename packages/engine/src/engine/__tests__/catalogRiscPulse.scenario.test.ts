/**
 * RISC laser pulse module (MegaMek 48fcb2f64a1b): a laser linked to a working
 * module may be fired in Pulse mode for -2 to hit and +2 heat
 * (LaserWeapon.java:132-141, WeaponMounted.java:195). An attack roll of 2 in
 * that mode blows the module up (PulseLaserWeaponHandler.java:72-79): 2 points
 * inside the arm with no criticals of their own, the pilot's explosion hits and
 * the laser is lost (TWGameManager.java:24643-24660).
 */
import type {
  IAttackDeclaredPayload,
  IAttackIntentState,
  ICriticalHitResolvedPayload,
  IDamageAppliedPayload,
  IGameEvent,
  IWeaponStatus,
} from '@/types/gameplay';

import { projectComposerAssignments } from '@/lib/battle-session/planning/attackForecast';
import { deriveVolleyLedgerTotals } from '@/lib/battle-session/planning/attackIntent.derive';
import { GameEventType } from '@/types/gameplay';
import { resolveCriticalHits } from '@/utils/gameplay/criticalHitResolution';
import { appendCritInducedAmmoExplosionEvents } from '@/utils/gameplay/gameSessionAttackResolution.ammoExplosions';
import { weaponRangeProfile } from '@/utils/gameplay/range';
import { weaponFireModes } from '@/utils/gameplay/weaponAttackBuilder';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const TEMPLAR = 'battlemechs/6-dark-age/standard/Templar TLR1-ORISC';
const WENDIGO = 'battlemechs/6-dark-age/standard/Wendigo-XR (Prime)';

const stateOf = (battle: ICatalogBattle) =>
  battle.session.getSession().currentState.units[battle.attacker.id];

function weaponNamed(battle: ICatalogBattle, name: string) {
  const weapon = battle.attacker.weapons.find((w) => w.name === name);
  if (!weapon) throw new Error(`No ${name}`);
  return weapon;
}

const pulseWeapons = (battle: ICatalogBattle): readonly string[] =>
  battle.attacker.weapons
    .filter((w) =>
      weaponFireModes(w.id, w.name, stateOf(battle)).includes('Pulse'),
    )
    .map((w) => w.name)
    .sort();

const payloads = <T>(
  events: readonly IGameEvent[],
  type: GameEventType,
): readonly T[] =>
  events.filter((e) => e.type === type).map((e) => e.payload as T);

function fireLargeLaser(mode: 'Pulse' | undefined, dice: readonly number[]) {
  const battle = catalogBattle(TEMPLAR, 6);
  const { id } = weaponNamed(battle, 'Large Laser');
  const { events } = battle.fire([id], dice, mode && { [id]: mode });
  const [declared] = payloads<IAttackDeclaredPayload>(
    events,
    GameEventType.AttackDeclared,
  );
  return { battle, events, id, declared, shot: declared.weaponAttacks![0] };
}

describe('RISC laser pulse module', () => {
  it('offers Pulse on each laser linked to a module', () => {
    expect(pulseWeapons(catalogBattle(TEMPLAR, 6))).toEqual([
      'ER Large Laser',
      'Large Laser',
    ]);
    expect(pulseWeapons(catalogBattle(WENDIGO, 6))).toEqual(
      Array(4).fill('ER Medium Laser'),
    );
  });

  it('fires the standard shot unless Pulse is chosen', () => {
    const { shot } = fireLargeLaser(undefined, [3, 3]);
    expect(shot.mode).not.toBe('Pulse');
    expect(shot.heat).toBe(8);
  });

  it('takes 2 off the number to hit and adds 2 heat', () => {
    const standard = fireLargeLaser(undefined, [3, 3]);
    const pulse = fireLargeLaser('Pulse', [3, 3]);

    expect(pulse.shot.mode).toBe('Pulse');
    expect(pulse.shot.heat).toBe(10);
    expect(pulse.declared.toHitNumber).toBe(standard.declared.toHitNumber - 2);

    pulse.battle.nextWeaponPhase();
    expect(
      payloads<{ unitId: string; amount: number; source: string }>(
        pulse.battle.session.getSession().events,
        GameEventType.HeatGenerated,
      ).filter((p) => p.unitId === 'attacker' && p.source === 'firing'),
    ).toEqual([expect.objectContaining({ amount: 10 })]);
  });

  it('shows the same number and heat before the shot', () => {
    const battle = catalogBattle(TEMPLAR, 6);
    const laser = weaponNamed(battle, 'Large Laser');
    const session = battle.session.getSession();
    const status: IWeaponStatus = {
      id: laser.id,
      name: laser.name,
      location: 'left_arm',
      destroyed: false,
      firedThisTurn: false,
      heat: laser.heat,
      damage: laser.damage,
      ranges: weaponRangeProfile(laser),
    };
    const intent = (mode: 'Pulse' | undefined): IAttackIntentState => ({
      focusedTargetId: 'target',
      composedTwist: null,
      assignments: [{ weaponId: laser.id, targetId: 'target', mode }],
    });
    const context = {
      active: true,
      attackerId: 'attacker',
      unit: stateOf(battle),
      weapons: [status],
      session,
      grid: battle.session.getGrid(),
      gunnery: 4,
      heatDissipation: 26,
      movementHeat: 0,
    };
    const numberFor = (mode: 'Pulse' | undefined) =>
      projectComposerAssignments(intent(mode), context).forecasts.get(laser.id)
        ?.finalToHit;
    const declared = fireLargeLaser('Pulse', [3, 3]).declared;

    expect(numberFor('Pulse')).toBe(declared.toHitNumber);
    expect(numberFor(undefined)).toBe(declared.toHitNumber + 2);
    expect(
      deriveVolleyLedgerTotals({
        state: intent('Pulse'),
        weapons: [status],
        hitProbabilityByWeaponId: {},
        movementHeat: 0,
        heatDissipation: 26,
      }).weaponHeat,
    ).toBe(10);
  });

  it('blows up on an attack roll of 2 in Pulse mode', () => {
    const { battle, events, id } = fireLargeLaser('Pulse', [1, 1]);

    expect(
      payloads<ICriticalHitResolvedPayload>(
        events,
        GameEventType.CriticalHitResolved,
      ),
    ).toEqual([
      expect.objectContaining({
        unitId: 'attacker',
        location: 'left_arm',
        linkedCriticalWeaponId: id,
        explosionDamage: 2,
        destroyed: true,
      }),
    ]);
    expect(
      payloads<IDamageAppliedPayload>(events, GameEventType.DamageApplied),
    ).toEqual([
      expect.objectContaining({
        unitId: 'attacker',
        location: 'left_arm',
        damage: 2,
      }),
    ]);
    expect(stateOf(battle).pilotWounds).toBe(2);
    expect(stateOf(battle).componentDamage?.weaponsDestroyed).toEqual([id]);
    // The other module of the arm still works.
    expect(pulseWeapons(battle)).toEqual(['ER Large Laser']);
  });

  it('does not blow up on a 2 in the standard mode', () => {
    const { battle, events } = fireLargeLaser(undefined, [1, 1]);

    expect(payloads(events, GameEventType.CriticalHitResolved)).toEqual([]);
    expect(stateOf(battle).pilotWounds).toBe(0);
  });

  it('explodes when a critical hit lands on it, while its laser works', () => {
    const battle = catalogBattle(TEMPLAR, 6);
    const unit = stateOf(battle);
    const manifest = unit.criticalSlotManifest!;
    // The second module of the arm, which serves the Large Laser.
    const onlyModule = {
      ...manifest,
      left_arm: manifest.left_arm.filter((slot) => slot.slotIndex === 7),
    };
    const hit = (destroyed: readonly string[]) =>
      resolveCriticalHits(
        'attacker',
        'left_arm',
        onlyModule,
        { ...unit.componentDamage!, weaponsDestroyed: [...destroyed] },
        () => 1,
        1,
      );
    const laser = weaponNamed(battle, 'Large Laser').id;

    const { events } = hit([]);
    expect(events[0].payload).toMatchObject({
      linkedCriticalWeaponId: laser,
      explosionDamage: 2,
    });
    const next = appendCritInducedAmmoExplosionEvents({
      session: battle.session.getSession(),
      criticalEvents: events,
      targetId: 'attacker',
      // Would be a critical hit on any structure that rolled for one.
      d6Roller: () => 6,
    });
    const after = next.events.slice(battle.session.getSession().events.length);
    expect(
      payloads<IDamageAppliedPayload>(after, GameEventType.DamageApplied),
    ).toEqual([expect.objectContaining({ location: 'left_arm', damage: 2 })]);
    expect(payloads(after, GameEventType.CriticalHitResolved)).toEqual([]);

    expect(hit([laser]).events[0].payload).not.toHaveProperty(
      'explosionDamage',
    );
  });
});
