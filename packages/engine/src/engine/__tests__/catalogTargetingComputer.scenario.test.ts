/**
 * A catalog unit's targeting computer in a player's battle: -1 to hit for a
 * direct-fire weapon only (ComputeAttackerToHitMods.java:341-346, MegaMek
 * 48fcb2f64), and nothing once the computer is destroyed (Entity.java:7026-7034).
 */
import type {
  IAttackDeclaredPayload,
  ICriticalHitResolvedPayload,
} from '@/types/gameplay';

import {
  attackerStateForSelected,
  targetStateForAttackPlan,
} from '@/components/gameplay/CombatPlanningPanel.model';
import { GameEventType } from '@/types/gameplay';
import { buildToHitForecast } from '@/utils/gameplay/toHit/forecast';

import {
  catalogBattle,
  catalogUnitFiles,
  readCatalogUnit,
  type ICatalogBattle,
} from './catalogBattle';

function unit(name: string) {
  const file = catalogUnitFiles('battlemechs').find((path) =>
    path.endsWith(`/${name}`),
  );
  if (!file) throw new Error(`No unit file ${name}`);
  return readCatalogUnit(file);
}

const TC = 'Targeting Computer';

/**
 * The targeting computer modifier one unit is shown before firing a weapon at
 * the other, and the one its attack is then declared with.
 */
function computerAid(
  battle: ICatalogBattle,
  shooter: 'attacker' | 'target',
  weaponName: string,
) {
  const from = battle[shooter];
  const at = battle[shooter === 'attacker' ? 'target' : 'attacker'];
  // The last mount: the Warhammer's first lasers ride with the computer.
  const weapon = from.weapons.filter((w) => w.name === weaponName).at(-1);
  if (!weapon) throw new Error(`No ${weaponName}`);
  const session = battle.session.getSession();
  const state = attackerStateForSelected({
    id: from.id,
    state: session.currentState.units[from.id],
    unit: { id: from.id, gunnery: 4 },
  } as Parameters<typeof attackerStateForSelected>[0]);
  const seen = targetStateForAttackPlan(at.id, session);
  if (!state || !seen) throw new Error('No preview');
  const [preview] = buildToHitForecast(
    state,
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
    3,
  );
  battle.session.applyAttack(from.id, at.id, [weapon.id]);
  const declared = battle.session
    .getSession()
    .events.filter((event) => event.type === GameEventType.AttackDeclared)
    .map((event) => event.payload as IAttackDeclaredPayload)
    .filter((payload) => payload.attackerId === from.id)
    .at(-1);
  if (!declared) throw new Error('No attack declared');
  const value = (
    modifiers: readonly { readonly name: string; readonly value: number }[],
  ): number => modifiers.find((m) => m.name === TC)?.value ?? 0;
  return {
    preview: value(preview.modifiers),
    declared: value(declared.modifiers ?? []),
  };
}

describe('the targeting computer of a catalog unit in battle', () => {
  it.each([
    ['ER Medium Laser', -1],
    ['Rotary AC/5', -1],
    ['LRM 10', 0],
    ['Machine Gun', 0],
  ])('gives an Argus firing its %s %i', (weaponName, value) => {
    const battle = catalogBattle(unit('Argus AGS-4D'), 3);

    expect(computerAid(battle, 'attacker', weaponName)).toEqual({
      preview: value,
      declared: value,
    });
  });

  it('is lost with the side torso that carries it', () => {
    const battle = catalogBattle(unit('Atlas AS7-D'), 3, unit('Warhammer C 3'));
    const gun = battle.attacker.weapons.find((w) => w.name === 'AC/20');
    if (!gun) throw new Error('No AC/20');
    const left = () =>
      battle.session.getSession().currentState.units[battle.target.id];
    for (let turn = 0; turn < 3; turn++) {
      if (left().destroyedLocations.includes('left_torso')) break;
      // Hit, left torso, and no critical hit.
      battle.fire([gun.id], [6, 5, 4, 4, 1, 1, 1, 1]);
      battle.nextWeaponPhase();
    }

    expect(left().destroyedLocations).toContain('left_torso');
    expect(computerAid(battle, 'target', 'ER Medium Laser (Clan)')).toEqual({
      preview: 0,
      declared: 0,
    });
  });

  it('is lost to a critical hit on one of its slots', () => {
    const battle = catalogBattle(unit('Atlas AS7-D'), 3, unit('Warhammer C 3'));
    const gun = (name: string): string =>
      battle.attacker.weapons.find((w) => w.name === name)?.id ?? '';
    // Two shots into the left torso open it; the dice then pick slot 8.
    const { events } = battle.fire(
      [gun('AC/20'), gun('Medium Laser')],
      [6, 5, 4, 4, 6, 5, 4, 4, 4, 4, 4, 4, 2, 3],
    );
    const hits = events
      .filter((event) => event.type === GameEventType.CriticalHitResolved)
      .map((event) => event.payload as ICriticalHitResolvedPayload);
    battle.nextWeaponPhase();

    expect(hits.map((hit) => hit.componentName)).toContain(
      'CLTargeting Computer',
    );
    expect(computerAid(battle, 'target', 'ER Medium Laser (Clan)')).toEqual({
      preview: 0,
      declared: 0,
    });
  });
});
