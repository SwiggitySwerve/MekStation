/**
 * What is mounted in a limb goes with it when a critical hit blows it off:
 * nothing there explodes (MegaMek 48fcb2f64 Entity.java:13861-13940 marks the
 * slots and mounts as missing, and TWGameManager.java:23343-23391 returns).
 */
import type { ICriticalHitResolvedPayload, IGameEvent } from '@/types/gameplay';

import { GameEventType } from '@/types/gameplay';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';

import {
  catalogBattle,
  type CatalogUnitFile,
  readCatalogUnit,
} from './catalogBattle';

/** The part of a unit file that says how thick its armor is. */
interface ISource {
  readonly armor: { readonly allocation: Readonly<Record<string, unknown>> };
}

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** Fifty SRM rounds in the left arm. */
const DERVISH = 'battlemechs/1-age-of-war/experimental/Dervish DV-1S';
/** A Gauss rifle in the left arm. */
const SENTINEL = 'battlemechs/2-star-league/advanced/Sentinel STN-3Lb';
const LASERS = ['atlas-as7-d-medium-laser-1', 'atlas-as7-d-medium-laser-2'];
const HIT = [6, 6];
const LEFT_ARM = [4, 6];
// Damage reads the first die of each pair.
const BLOWN_OFF = [6, 6, 6, 6];
/** One critical hit, in the lower half of the slots. */
const oneCritical = (slot: number) => [4, 4, 4, 4, 1, 1, slot, slot];

/** Two lasers at an arm with nine points of armor, then the critical roll. */
function shootArm(file: string, critical: readonly number[]) {
  const source = readCatalogUnit(file) as unknown as ISource;
  const allocation = { ...source.armor.allocation, LEFT_ARM: 9 };
  const battle = catalogBattle(ATLAS, 3, {
    ...source,
    armor: { ...source.armor, allocation },
  } as unknown as CatalogUnitFile);
  const { events } = battle.fire(LASERS, [
    ...HIT,
    ...LEFT_ARM,
    ...HIT,
    ...LEFT_ARM,
    ...critical,
  ]);
  return {
    events,
    unit: battle.session.getSession().currentState.units.target,
  };
}

const count = (events: readonly IGameEvent[], type: GameEventType) =>
  events.filter((event) => event.type === type).length;

const slotHits = (events: readonly IGameEvent[]) =>
  events
    .filter(({ type }) => type === GameEventType.CriticalHitResolved)
    .map(({ payload }) => payload as ICriticalHitResolvedPayload);

describe('a limb blown off by a critical hit', () => {
  it.each([
    ['ammunition', DERVISH, 'ammo', 5],
    ['Gauss rifle', SENTINEL, 'weapon', 3],
  ])('takes its %s along unexploded', (_, file, componentType, slot) => {
    const hit = shootArm(file, oneCritical(slot));
    expect(slotHits(hit.events)).toContainEqual(
      expect.objectContaining({ componentType, destroyed: true }),
    );
    // The blast hurts the pilot too.
    expect(hit.unit.pilotWounds).toBeGreaterThan(0);

    const { events, unit } = shootArm(file, BLOWN_OFF);
    expect(count(events, GameEventType.AmmoExplosion)).toBe(0);
    expect(unit).toMatchObject({
      destroyed: false,
      pilotWounds: 0,
      destroyedLocations: ['left_arm'],
    });
    // The log still names every slot that went.
    const slots = slotHits(events);
    expect(slots.map((gone) => gone.componentType)).toContain(componentType);
    expect(slots.every(({ missing }) => missing)).toBe(true);
    expect(slots.map(({ effect }) => effect)).not.toContainEqual(
      expect.stringContaining('explosion'),
    );
  });

  it('leaves no rounds that a launcher could fire or heat set off', () => {
    const { unit } = shootArm(DERVISH, BLOWN_OFF);
    expect(
      Object.values(usableAmmo(unit) ?? {})
        .filter(({ weaponType }) => weaponType === 'srm-2')
        .map(({ location, remainingRounds }) => [location, remainingRounds]),
    ).toEqual([
      ['left_arm', 0],
      ['right_arm', 50],
    ]);
  });
});
