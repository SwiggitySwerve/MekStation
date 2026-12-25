/** Artillery from the catalog fired at aircraft in flight (flak). */
import { COMBAT_RANGED_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatRangedBaselineSchemaPack';
import { chooseArtilleryOrder } from '@/simulation/ai/artilleryOrders';
import {
  GameEventType,
  type IDamageAppliedPayload,
  type IHexAttackResolvedPayload,
} from '@/types/gameplay';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';
import { hexDistance } from '@/utils/gameplay/hexMath';

import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const ATLAS_C3 = 'battlemechs/3-succession-wars/experimental/Atlas C 3';
const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const STUKA = 'aerospace/Stuka STU-K5';
const FIELD_ARROW = 'infantry/field-artillery-arrow-iv';
const CANNON = 'battlemechs/6-dark-age/standard/Orca OC-1X';

const targetHex = ({ session }: ICatalogBattle) =>
  session.getSession().currentState.units.target.position;

function preview(battle: ICatalogBattle, flakTargetId = 'target') {
  return previewHexAttack({
    session: battle.session.getSession(),
    grid: battle.session.getGrid(),
    attackerId: 'attacker',
    hex: targetHex(battle),
    targetKind: 'artillery',
    flakTargetId,
    unitWeapons: battle.attacker.weapons,
  });
}

/** Burst one shell at the aircraft with this roll and end the phase. */
function shoot(battle: ICatalogBattle, dice: readonly number[]) {
  const { session } = battle;
  const from = session.getSession().events.length;
  const { shot } = preview(battle).weapons.find((weapon) => weapon.shot)!;
  session.applyHexAttack({
    attackerId: 'attacker',
    hex: targetHex(battle),
    targetKind: 'artillery',
    flakTargetId: 'target',
    weaponIds: [shot!.weaponId],
  });
  battle.load(dice);
  session.advancePhase();
  const events = session.getSession().events.slice(from);
  const resolved = events.find(
    ({ type }) => type === GameEventType.HexAttackResolved,
  )!;
  return {
    events,
    resolved: resolved.payload as IHexAttackResolvedPayload,
    damaged: events
      .filter(({ type }) => type === GameEventType.DamageApplied)
      .map(({ payload }) => payload as IDamageAppliedPayload),
  };
}

it.each([3, 8])('shows its number at %i hexes', (distance) => {
  const shot = preview(catalogBattle(ATLAS_C3, distance, STUKA)).weapons.find(
    (weapon) => weapon.shot,
  )?.shot;
  // Gunnery 4, +3, -2 for flak and +1 for altitude 4; no range, no penalty for
  // how the aircraft flies, and no shortest range.
  expect(shot).toMatchObject({ toHitNumber: 6, flakTargetId: 'target' });
  expect(shot?.modifiers?.filter(({ value }) => value !== 0)).toEqual([
    expect.objectContaining({ value: 4 }),
    expect.objectContaining({ name: 'Artillery at a unit in the air' }),
    expect.objectContaining({ name: 'Flak', value: -2 }),
    expect.objectContaining({ name: 'Target altitude', value: 1 }),
  ]);
});

it('bursts at the aircraft for the full damage', () => {
  const battle = catalogBattle(ATLAS_C3, 8, STUKA);
  const { events, resolved, damaged } = shoot(battle, [3, 3]);
  expect(resolved).toMatchObject({
    hit: true,
    toHitNumber: 6,
    damage: 20,
    flak: { targetId: 'target', aircraft: true, altitude: 4 },
  });
  expect(new Set(damaged.map(({ unitId }) => unitId))).toEqual(
    new Set(['target']),
  );
  expect(damaged.reduce((sum, { damage }) => sum + damage, 0)).toBe(20);
  for (const type of [
    GameEventType.HexAttackDeclared,
    GameEventType.HexAttackResolved,
  ]) {
    const schema = COMBAT_RANGED_BASELINE_SCHEMA_PACK.find(
      ({ eventType }) => eventType === type,
    )?.schemas[0];
    const { payload } = events.find((event) => event.type === type)!;
    expect(() => schema!.parse(payload)).not.toThrow();
  }
});

it('misses with a burst elsewhere that harms nobody on the ground', () => {
  const { resolved, damaged } = shoot(
    catalogBattle(ATLAS_C3, 8, STUKA),
    [2, 3, 1],
  );
  expect(resolved.hit).toBe(false);
  expect(hexDistance(resolved.hex, resolved.landed!)).toBe(1);
  expect(damaged).toEqual([]);
});

it('leaves the aircraft alone when the shell is aimed at the ground', () => {
  const battle = catalogBattle(ATLAS_C3, 8, STUKA);
  const { session } = battle;
  const from = session.getSession().events.length;
  session.applyHexAttack({
    attackerId: 'attacker',
    hex: targetHex(battle),
    targetKind: 'artillery',
    weaponIds: [
      battle.attacker.weapons.find(({ name }) => /arrow/i.test(name))!.id,
    ],
  });
  battle.load([6, 6]);
  session.advancePhase();
  expect(
    session
      .getSession()
      .events.slice(from)
      .filter(({ type }) => type === GameEventType.DamageApplied),
  ).toEqual([]);
});

it('lets field guns fire at aircraft, but no cannon', () => {
  expect(
    preview(catalogBattle(FIELD_ARROW, 8, STUKA)).weapons.some(
      ({ shot }) => shot,
    ),
  ).toBe(true);
  expect(
    preview(catalogBattle(CANNON, 8, STUKA))
      .weapons.filter(({ weaponName }) => /cannon/i.test(weaponName))
      .map(({ blocked }) => blocked),
  ).toEqual(['Only field artillery bursts in the air']);
});

it('refuses a unit on the ground and one beyond 17 hexes', () => {
  expect(preview(catalogBattle(ATLAS_C3, 8, ATLAS)).blocked).toBe(
    'No such enemy flies over that hex',
  );
  expect(
    preview(catalogBattle(ATLAS_C3, 18, STUKA))
      .weapons.filter(({ weaponName }) => /arrow/i.test(weaponName))
      .map(({ blocked }) => blocked),
  ).toEqual(['Artillery reaches units in the air up to 17 hexes']);
});

it('is chosen by the computer against an aircraft', () => {
  const battle = catalogBattle(ATLAS_C3, 8, STUKA);
  const log = battle.session.getSession();
  expect(
    chooseArtilleryOrder({
      log,
      grid: battle.session.getGrid(),
      unitId: 'attacker',
      weapons: battle.attacker.weapons,
      known: log.currentState.units,
    }),
  ).toMatchObject({ flakTargetId: 'target', targetKind: 'artillery' });
});
