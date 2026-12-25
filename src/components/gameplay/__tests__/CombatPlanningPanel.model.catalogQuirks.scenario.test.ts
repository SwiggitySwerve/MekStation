/**
 * To-hit design quirks of catalog units in a player's battle: what the planning
 * panel previews and what the attack is declared with. Each quirked unit is
 * compared with the same unit read without its quirks.
 */
import type { IAttackDeclaredPayload } from '@/types/gameplay';

import {
  catalogBattle,
  readCatalogUnit,
  type CatalogUnitFile,
  type ICatalogBattle,
} from '@/engine/__tests__/catalogBattle';
import {
  find,
  unit,
  plain,
  ATLAS,
  payloads,
  reach,
} from '@/engine/__tests__/catalogQuirks.test-helpers';
import { forecastOptionsForAttackPlan } from '@/lib/battle-session/planning/combatPlan';
import { GameEventType, GamePhase, MovementType } from '@/types/gameplay';
import { buildToHitForecast } from '@/utils/gameplay/toHit/forecast';
import {
  buildWeaponAttackAttackerToHitState,
  buildWeaponAttackTargetToHitState,
} from '@/utils/gameplay/toHit/stateHydration';

/** Run the attacker one hex forward, then stand in the weapon phase. */
function run(battle: ICatalogBattle): void {
  battle.session.advancePhase();
  reach(battle, GamePhase.Movement);
  const at = battle.session.getSession().currentState.units[battle.attacker.id];
  battle.session.applyMovement(
    battle.attacker.id,
    { q: at.position.q, r: at.position.r - 1 },
    at.facing,
    MovementType.Run,
  );
  reach(battle, GamePhase.WeaponAttack);
}

interface IShotOptions {
  readonly target?: CatalogUnitFile;
  readonly running?: boolean;
}

/**
 * Fire the first mount of a weapon. Returns the modifiers the player is shown
 * before firing and the ones the attack was declared with.
 */
function shot(
  attacker: CatalogUnitFile,
  weaponName: string,
  distance: number,
  { target = ATLAS, running = false }: IShotOptions = {},
) {
  const battle = catalogBattle(attacker, distance, target);
  if (running) run(battle);
  const weapon = battle.attacker.weapons.find((w) => w.name === weaponName);
  if (!weapon) throw new Error(`No ${weaponName} on ${attacker.chassis}`);
  const session = battle.session.getSession();
  const state = session.currentState.units[battle.attacker.id];
  const selected = {
    id: battle.attacker.id,
    state,
    unit: { id: battle.attacker.id, gunnery: 4 },
  } as Parameters<typeof forecastOptionsForAttackPlan>[0]['selected'] & object;
  const shooter = buildWeaponAttackAttackerToHitState(
    selected.state,
    selected.unit.gunnery,
  );
  const seen = buildWeaponAttackTargetToHitState(
    session.currentState.units[battle.target.id],
    false,
  );
  const [preview] = buildToHitForecast(
    shooter,
    seen,
    [
      {
        weaponId: weapon.id,
        weaponName: weapon.name,
        shortRange: weapon.shortRange,
        mediumRange: weapon.mediumRange,
        longRange: weapon.longRange,
        minRange: weapon.minRange,
      },
    ],
    running ? distance - 1 : distance,
    forecastOptionsForAttackPlan({
      isIndirectFire: false,
      grid: battle.session.getGrid(),
      selected,
      session,
      targetUnitId: battle.target.id,
    }),
  );
  battle.fire([weapon.id], [3, 4]);
  const declared = payloads<IAttackDeclaredPayload>(
    battle,
    GameEventType.AttackDeclared,
  ).at(-1);
  if (!declared) throw new Error('No attack declared');
  const named = (
    list: readonly { readonly name: string; readonly value: number }[],
  ): Record<string, number> =>
    Object.fromEntries(
      list.filter((m) => m.value !== 0).map((m) => [m.name, m.value]),
    );
  return {
    preview: { total: preview.finalToHit, ...named(preview.modifiers) },
    declared: {
      total: declared.toHitNumber,
      ...named(declared.modifiers ?? []),
    },
  };
}

describe('to-hit quirks of a catalog unit in battle', () => {
  // A landed VTOL has no altitude, so only aerospace targets fly here.
  it('takes 2 off an anti-air shot at a flying fighter', () => {
    const fighter = readCatalogUnit(find('Stingray F-90', 'aerospace'));
    const quirked = shot(unit('JagerMech JM6-A'), 'AC/2', 5, {
      target: fighter,
    });

    expect(quirked.declared).toMatchObject({ 'Anti-Air Targeting': -2 });
    expect(quirked.preview).toMatchObject({ 'Anti-Air Targeting': -2 });
  });

  it.each([
    ['Panther PNT-9R', 'PPC', 5, 'Improved Targeting', -1],
    [
      'Clint IIC Unknown',
      'ER Medium Laser (Clan)',
      8,
      'Improved Targeting',
      -1,
    ],
    [
      'Clint IIC Unknown',
      'ER Medium Laser (Clan)',
      12,
      'Improved Targeting',
      -1,
    ],
    ['Crossbow CRS-6B', 'LRM 10', 16, 'Poor Targeting', 1],
    ['Swordsman SWD-1', 'AC/5', 5, 'Accurate Weapon', -1],
  ])(
    '%s firing its %s at %i hexes shows %s',
    (name, weapon, distance, modifier, value) => {
      const quirked = shot(unit(name), weapon, distance);
      const bare = shot(plain(name), weapon, distance);

      expect(quirked.declared).toMatchObject({ [modifier]: value });
      expect(quirked.declared.total).toBe(bare.declared.total + value);
      expect(quirked.preview).toMatchObject({ [modifier]: value });
      expect(quirked.preview.total).toBe(quirked.declared.total);
    },
  );

  it('takes 1 off a stable weapon fired while running', () => {
    const quirked = shot(unit('Cestus CTS-6Y'), 'Gauss Rifle', 6, {
      running: true,
    });

    expect(quirked.declared).toMatchObject({ 'Stable Weapon': -1 });
    expect(quirked.preview).toMatchObject({ 'Stable Weapon': -1 });
  });

  // MegaMek defines Distracting (Quirks.java:90) and reads it nowhere, and
  // Low Profile only turns bare hits into glancing blows
  // (WeaponHandler.java:2445-2447).
  it.each([
    ['Gladiator A', 'Distracting'],
    ['Black Hawk A', 'Low Profile'],
  ])('is as easy to hit a %s with %s as without', (name, modifier) => {
    const quirked = shot(ATLAS, 'Medium Laser', 3, { target: unit(name) });
    const bare = shot(ATLAS, 'Medium Laser', 3, { target: plain(name) });

    expect(quirked.declared).not.toHaveProperty([modifier]);
    expect(quirked.declared.total).toBe(bare.declared.total);
    expect(quirked.preview.total).toBe(quirked.declared.total);
  });
});
