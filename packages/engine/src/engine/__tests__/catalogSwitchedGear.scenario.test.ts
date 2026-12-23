/**
 * A player charges a PPC capacitor and switches a Blue Shield field damper.
 * MegaMek 48fcb2f64a1b MiscType.java:8235,9705, PPCHandler.java:73-132,
 * HeatResolver.java:448-463, TWRulesWeapons.java:150, Mounted.java:1381,
 * ComputeToHitIsImpossible.java:1842, TWGameManager.java:18020.
 */
import {
  GameEventType,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
} from '@/types/gameplay';
import { weaponImpactForStatus } from '@/utils/gameplay/combatProjection.weaponOptions';
import { equipmentOrders } from '@/utils/gameplay/equipmentSwitch';
import { standingHeat } from '@/utils/gameplay/heat';
import { weaponsWithArrays } from '@/utils/gameplay/machineGunArrays';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const COLOSSUS = 'battlemechs/4-clan-invasion/standard/Colossus CLS-5S';
const QUASIMODO = 'battlemechs/6-dark-age/standard/Quasimodo QSM-3D';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';

/** An attack roll, a front hit on the center torso, then dice that crit nothing. */
const HIT = [6, 6, 3, 4];

const state = ({ session }: ICatalogBattle) =>
  session.getSession().currentState;

/** The unit's PPC in the left arm. */
function armPpc(battle: ICatalogBattle): string {
  const ppc = battle.attacker.weapons.find(
    (weapon) => weapon.name === 'PPC' && weapon.location === 'LEFT_ARM',
  );
  if (!ppc) throw new Error('No left arm PPC');
  return ppc.id;
}

const damage = (events: readonly { type: string; payload: unknown }[]) =>
  events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => (payload as IDamageAppliedPayload).damage);

const firingHeat = ({ session }: ICatalogBattle, turn: number) =>
  session
    .getSession()
    .events.filter(
      (event) =>
        event.turn === turn && event.type === GameEventType.HeatGenerated,
    )
    .map(
      (event) =>
        event.payload as {
          unitId: string;
          source: string;
          amount: number;
        },
    )
    .filter(
      ({ unitId, source }) => unitId === 'attacker' && source === 'firing',
    )
    .reduce((sum, { amount }) => sum + amount, 0);

/** The attacker orders in its own activation; the opponent holds fire first. */
function order(
  battle: ICatalogBattle,
  unitId: 'attacker' | 'target',
  on: boolean,
  weaponId?: string,
): void {
  if (unitId === 'attacker')
    battle.session.applyAttack('target', 'attacker', []);
  battle.session.switchEquipment(unitId, on, weaponId);
}

describe('a Colossus CLS-5S with PPC capacitors', () => {
  it('spends a turn charging: no shot, 5 heat', () => {
    const battle = catalogBattle(COLOSSUS, 9);
    const ppc = armPpc(battle);
    const { turn } = state(battle);
    order(battle, 'attacker', true, ppc);

    const { events } = battle.fire([ppc], HIT);
    expect(
      events.some(({ type }) => type === GameEventType.AttackDeclared),
    ).toBe(false);
    expect(standingHeat(state(battle).units.attacker)).toBe(5);
    battle.nextWeaponPhase();
    expect(firingHeat(battle, turn)).toBe(5);
    expect(state(battle).units.attacker.ppcCapacitors?.[ppc]).toBe('charged');
  });

  it('then hits for 15, makes 15 heat and is empty again', () => {
    const battle = catalogBattle(COLOSSUS, 9);
    const ppc = armPpc(battle);
    order(battle, 'attacker', true, ppc);
    battle.nextWeaponPhase();

    const unit = state(battle).units.attacker;
    const row = {
      ...battle.attacker.weapons.find(({ id }) => id === ppc)!,
      location: 'RIGHT_ARM',
      ranges: { short: 6, medium: 12, long: 18 },
      destroyed: false,
      firedThisTurn: false,
    };
    const [shown] = weaponsWithArrays([row], unit);
    expect(weaponImpactForStatus(shown, 9).damage).toBe(15);

    const { turn } = state(battle);
    const { events } = battle.fire([ppc], HIT);
    expect(damage(events)).toEqual([15]);
    battle.nextWeaponPhase();
    expect(firingHeat(battle, turn)).toBe(15);
    expect(state(battle).units.attacker.ppcCapacitors).toEqual({});
    expect(damage(battle.fire([ppc], HIT).events)).toEqual([10]);
  });

  it('keeps a held charge at 5 heat a turn until it is switched off', () => {
    const battle = catalogBattle(COLOSSUS, 9);
    const ppc = armPpc(battle);
    order(battle, 'attacker', true, ppc);
    battle.nextWeaponPhase();
    const held = state(battle).turn;
    battle.nextWeaponPhase();
    expect(firingHeat(battle, held)).toBe(5);

    order(battle, 'attacker', false, ppc);
    battle.nextWeaponPhase();
    const after = state(battle).turn;
    battle.nextWeaponPhase();
    expect(firingHeat(battle, after)).toBe(0);
  });

  it('loses the PPC to an attack roll of 2 with a charge', () => {
    const battle = catalogBattle(COLOSSUS, 9);
    const ppc = armPpc(battle);
    order(battle, 'attacker', true, ppc);
    battle.nextWeaponPhase();

    battle.fire([ppc], [1, 1]);
    expect(
      state(battle).units.attacker.componentDamage?.weaponsDestroyed,
    ).toContain(ppc);
  });

  it('explodes for 15 when a charged PPC takes a critical hit', () => {
    const battle = catalogBattle(ATLAS, 3, COLOSSUS);
    const ppc = battle.target.weapons.find(
      (weapon) => weapon.name === 'PPC' && weapon.location === 'LEFT_ARM',
    )!.id;
    order(battle, 'target', true, ppc);
    battle.nextWeaponPhase();
    const slots = () =>
      state(battle).units.target.criticalSlotManifest?.left_arm ?? [];
    expect(
      slots()
        .filter((slot) => slot.explosionDamage === 15)
        .map((slot) => slot.componentName),
    ).toEqual(['PPC', 'PPC', 'PPC', 'PPC Capacitor']);

    // Two AC/20 hits on the left arm (32 armor): the second gets through. Each
    // critical die is the first of a rolled pair: 4 + 4 is one critical hit, and
    // 1 then 3 picks the arm's third slot, a PPC one.
    const ac20 = battle.attacker.weapons.find(({ name }) =>
      name.includes('AC/20'),
    )!.id;
    battle.fire([ac20], [6, 6, 5, 5]);
    battle.nextWeaponPhase();
    const { events } = battle.fire(
      [ac20],
      [6, 6, 5, 5, 4, 1, 4, 1, 1, 1, 3, 1],
    );
    const crits = events
      .filter(({ type }) => type === GameEventType.CriticalHitResolved)
      .map(({ payload }) => payload as ICriticalHitResolvedPayload);
    expect(crits[0]).toMatchObject({ location: 'left_arm' });
    expect(state(battle).units.target.ppcCapacitors?.[ppc]).toBe('fired');
    expect(damage(events)).toContain(15);
  });

  // A 10 is two critical hits: 1 then 6 picks the capacitor, then 1 then 3 a
  // PPC slot among those left.
  it('explodes once when one roll hits both the capacitor and its PPC', () => {
    const battle = catalogBattle(ATLAS, 3, COLOSSUS);
    const ppc = battle.target.weapons.find(
      (weapon) => weapon.name === 'PPC' && weapon.location === 'LEFT_ARM',
    )!.id;
    order(battle, 'target', true, ppc);
    battle.nextWeaponPhase();
    const ac20 = battle.attacker.weapons.find(({ name }) =>
      name.includes('AC/20'),
    )!.id;
    battle.fire([ac20], [6, 6, 5, 5]);
    battle.nextWeaponPhase();
    const { events } = battle.fire(
      [ac20],
      [6, 6, 5, 5, 5, 1, 5, 1, 1, 1, 6, 1, 1, 1, 3, 1],
    );
    const crits = events
      .filter(({ type }) => type === GameEventType.CriticalHitResolved)
      .map(({ payload }) => payload as ICriticalHitResolvedPayload);
    expect(crits.slice(0, 2).map((crit) => crit.componentName)).toEqual([
      'PPC Capacitor',
      'PPC',
    ]);
    expect(crits.filter((crit) => crit.explosionDamage === 15)).toHaveLength(1);
  });
});

describe('a Quasimodo QSM-3D with a Blue Shield', () => {
  function ppcShot(on: boolean): readonly number[] {
    const battle = catalogBattle(COLOSSUS, 9, QUASIMODO);
    if (on) order(battle, 'target', true);
    battle.nextWeaponPhase();
    return damage(battle.fire([armPpc(battle)], HIT).events);
  }

  it('takes a full PPC hit while the damper is off', () => {
    expect(ppcShot(false)).toEqual([10]);
  });

  it('takes half of it once the damper is on', () => {
    expect(ppcShot(true)).toEqual([5]);
  });

  // 18 armor on the arm: one AC/20 hit gets through, and 2 then 3 picks the
  // ninth slot, the damper's.
  it.each([
    [false, [20]],
    [true, [20, 5]],
  ])('explodes when hit only while on (%s)', (on, expected) => {
    const battle = catalogBattle(ATLAS, 3, QUASIMODO);
    if (on) order(battle, 'target', true);
    battle.nextWeaponPhase();
    const ac20 = battle.attacker.weapons.find(({ name }) =>
      name.includes('AC/20'),
    )!.id;
    const { events } = battle.fire(
      [ac20],
      [6, 6, 5, 5, 4, 1, 4, 1, 2, 1, 3, 1],
    );
    expect(damage(events)).toEqual(expected);
  });

  it('rolls from the sixth turn of use, and a low roll burns it out', () => {
    const battle = catalogBattle(ATLAS, 9, QUASIMODO);
    order(battle, 'target', true);
    const checks = () =>
      battle.session
        .getSession()
        .events.filter(({ type }) => type === GameEventType.BlueShieldChecked)
        .map(({ payload }) => payload as Record<string, unknown>);
    for (let turn = 0; turn < 6; turn += 1) battle.nextWeaponPhase();
    expect(checks().map(({ turnsUsed }) => turnsUsed)).toEqual([1, 2, 3, 4, 5]);
    battle.load([1, 1]);
    battle.nextWeaponPhase();
    expect(checks().at(-1)).toMatchObject({
      turnsUsed: 6,
      targetNumber: 3,
      roll: 2,
      burnedOut: true,
    });
    expect(equipmentOrders(battle.session.getSession(), 'target')).toEqual([]);
  });
});
