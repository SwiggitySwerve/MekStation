import { TerrainType, RangeBracket, type IHexGrid } from '@/types/gameplay';

import { START_FIRES } from '../hexFireId';
import {
  computeHexTargetTerrainChange,
  damagedWoodsTerrain,
  hexTargetAllShotsHit,
  hexTargetKinds,
  hexTargetToHit,
} from '../hexTarget';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '../terrainEncoding';

const hexOf = (terrain: string) => ({
  coord: { q: 0, r: 0 },
  occupantId: null,
  terrain,
  elevation: 0,
});
const building = (constructionFactor: number) =>
  JSON.stringify([
    { type: TerrainType.Building, level: 2, constructionFactor },
  ]);
const gridOf = (terrain: string): IHexGrid => ({
  config: { radius: 1 },
  hexes: new Map([['0,0', hexOf(terrain)]]),
});
const change = (terrain: string, kind: 'woods' | 'building', damage: number) =>
  computeHexTargetTerrainChange({
    grid: gridOf(terrain),
    hex: { q: 0, r: 0 },
    kind,
    damage,
    attackerId: 'a',
  });
const after = (terrain: string | undefined, damage: number) => {
  const next = damagedWoodsTerrain(terrain ?? '', damage);
  return next === undefined ? undefined : terrainFeaturesFromString(next);
};

describe('hex targets', () => {
  it('offers woods and buildings only', () => {
    const kinds = (terrain: string) => hexTargetKinds(hexOf(terrain), []);
    expect(kinds(TerrainType.LightWoods)).toEqual(['woods']);
    expect(kinds(building(40))).toEqual(['building']);
    expect(kinds(TerrainType.Rough)).toEqual([]);
    expect(hexTargetKinds(undefined, [])).toEqual([]);
  });

  it('lets them be set on fire with the rule, until they burn', () => {
    const kinds = (terrain: string) =>
      hexTargetKinds(hexOf(terrain), [START_FIRES]);
    expect(kinds(TerrainType.LightWoods)).toEqual(['woods', 'ignite']);
    expect(kinds(TerrainType.Rough)).toEqual([]);
    expect(
      kinds(
        JSON.stringify([
          { type: TerrainType.LightWoods, level: 1 },
          { type: TerrainType.Fire, level: 1 },
        ]),
      ),
    ).toEqual(['woods']);
  });

  // Terrains.java:591-598, TWGameManager.java:12079-12115
  it('keeps the damage light woods take until they are rough', () => {
    expect(after(TerrainType.LightWoods, 49)).toEqual([
      { type: TerrainType.LightWoods, level: 1, terrainFactor: 1 },
    ]);
    const once = damagedWoodsTerrain(TerrainType.LightWoods, 30);
    expect(after(once, 20)).toEqual([{ type: TerrainType.Rough, level: 1 }]);
  });

  it('thins heavy woods to light at a factor of 50 or less', () => {
    expect(after(TerrainType.HeavyWoods, 39)).toEqual([
      { type: TerrainType.HeavyWoods, level: 1, terrainFactor: 51 },
    ]);
    expect(after(TerrainType.HeavyWoods, 40)).toEqual([
      { type: TerrainType.LightWoods, level: 1, terrainFactor: 50 },
    ]);
    expect(after(TerrainType.HeavyWoods, 90)).toEqual([
      { type: TerrainType.Rough, level: 1 },
    ]);
  });

  it('lowers a building and brings it down at 0', () => {
    expect(
      terrainFeaturesFromString(
        change(building(40), 'building', 15)?.terrain ?? '',
      )[0]?.constructionFactor,
    ).toBe(25);
    expect(change(building(40), 'building', 40)).toMatchObject({
      terrain: terrainStringFromFeatures([
        { type: TerrainType.Rubble, level: 1 },
      ]),
      reason: 'weapons_fire',
    });
  });

  it('lands every projectile on woods and an adjacent building', () => {
    expect(hexTargetAllShotsHit('woods', 9, undefined)).toBe(true);
    expect(hexTargetAllShotsHit('building', 1, undefined)).toBe(true);
    expect(hexTargetAllShotsHit('building', 2, undefined)).toBe(false);
  });

  const toHit = (kind: 'woods' | 'building', range: number) =>
    hexTargetToHit({
      kind,
      hex: undefined,
      attacker: {
        gunnery: 4,
        movementType: 'walk' as never,
        heat: 0,
        damageModifiers: [],
      },
      range,
      rangeBracket: RangeBracket.Medium,
      interveningTerrain: [{ name: 'Woods', value: 1, source: 'terrain' }],
    }).toHitNumber;

  // Gunnery 4, medium 2, walked 1, immobile -4, woods between 1.
  it('counts a hex as immobile', () => {
    expect(toHit('woods', 4)).toBe(4);
    expect(toHit('building', 4)).toBe(4);
  });

  it('hits an adjacent building without a roll, not adjacent woods', () => {
    expect(toHit('building', 1)).toBe(2);
    expect(toHit('woods', 1)).toBe(4);
  });
});
