/**
 * Infantry and battle armor from the catalog shoot at a hex. MegaMek
 * 48fcb2f64a1b: ComputeToHitIsImpossible.java:439-445,
 * InfantryWeaponHandler.java:112-115, WeaponHandler.java:578.
 */
import type {
  HexTargetKind,
  IHexAttackResolvedPayload,
} from '@/types/gameplay';

import { GameEventType, TerrainType } from '@/types/gameplay';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';
import { START_FIRES } from '@/utils/gameplay/hexFireId';
import { hexNeighbor } from '@/utils/gameplay/hexMath';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { catalogBattle } from './catalogBattle';

const RIFLES = 'infantry/clan-foot-point-rifle';
const SQUAD = 'battlearmor/Achileus Light Battle Armor [Flamer](Sqd4)';

const WOODS = [{ type: TerrainType.LightWoods, level: 1 }];
const DEPOT = [
  {
    type: TerrainType.Building,
    level: 1,
    buildingId: 'depot',
    constructionFactor: 90,
  },
];

/** The unit with `features` in the hex before it. */
function facing(
  unit: string,
  features: typeof WOODS,
  targetKind: HexTargetKind,
) {
  const battle = catalogBattle(unit, 8, undefined, [START_FIRES]);
  const { session, attacker } = battle;
  const grid = session.getGrid();
  const state = session.getSession().currentState.units.attacker;
  const hex = hexNeighbor(state.position, state.facing);
  const key = `${hex.q},${hex.r}`;
  grid.hexes.set(key, {
    ...grid.hexes.get(key)!,
    terrain: terrainStringFromFeatures(features),
  });
  const preview = previewHexAttack({
    session: session.getSession(),
    grid,
    attackerId: 'attacker',
    hex,
    targetKind,
    unitWeapons: attacker.weapons,
  });
  return { ...battle, hex, preview };
}

function shoot(
  { session, hex, preview, load }: ReturnType<typeof facing>,
  targetKind: HexTargetKind,
  dice: readonly number[],
): IHexAttackResolvedPayload {
  const weapon = preview.weapons.find(({ shot }) => shot);
  if (!weapon) throw new Error(JSON.stringify(preview));
  session.applyHexAttack({
    attackerId: 'attacker',
    hex,
    targetKind,
    weaponIds: [weapon.weaponId],
  });
  load(dice);
  session.advancePhase();
  const resolved = session
    .getSession()
    .events.find(({ type }) => type === GameEventType.HexAttackResolved);
  return resolved?.payload as IHexAttackResolvedPayload;
}

it('hits a building next door with every trooper of a platoon', () => {
  const battle = facing(RIFLES, DEPOT, 'building');
  const line = battle.attacker.weapons[0];
  // The line's damage is that of the whole platoon.
  expect(shoot(battle, 'building', [1, 1])).toMatchObject({
    hit: true,
    damage: line.damage,
  });
});

it('hits it with every suit of a squad', () => {
  const battle = facing(SQUAD, DEPOT, 'building');
  const flamer = battle.preview.weapons.find(({ shot }) => shot)!;
  const facts = battle.attacker.weapons.find(
    ({ id }) => id === flamer.weaponId,
  )!.smallUnit!;
  const shooters = facts.carriedBy === 'squad' ? 4 : 1;
  expect(shoot(battle, 'building', [1, 1])).toMatchObject({
    hit: true,
    damage: shooters * (facts.damagePerHit ?? 0),
  });
});

it('clears no woods on foot or in battle armor', () => {
  for (const unit of [RIFLES, SQUAD])
    expect(facing(unit, WOODS, 'woods').preview.blocked).toBe(
      'Infantry cannot clear woods',
    );
});

it('lights a hex with flamers on a 4, and not with rifles', () => {
  const rifles = facing(RIFLES, WOODS, 'ignite').preview.weapons;
  expect(rifles.map(({ blocked }) => blocked)).toEqual(['Starts no fires']);
  // Hits, then a 4 lights the woods.
  const squad = facing(SQUAD, WOODS, 'ignite');
  expect(shoot(squad, 'ignite', [6, 6, 1, 3])).toMatchObject({
    damage: 0,
    ignitionNumber: 4,
    ignitionRoll: 4,
  });
});
