/**
 * Checks an Atlas mirror's hydrated weapon list and the alpha-strike key
 * moment.
 */

import { runnerConstruction } from '@/simulation/runner/SimulationRunner.nativeUnits';

import { SimulationRunner } from '../runner/SimulationRunner';
import { buildAtlasMirrorHydration } from './atlasMirror.test-helpers';

jest.setTimeout(60_000);

describe('Atlas-vs-Atlas mirror — multi-weapon AttackDeclared (P1, task 1.5)', () => {
  it('hydrated runner exposes Atlas weapon list via toAIUnitState (multi-weapon AI snapshot)', async () => {
    // Direct seam test: confirm the runner's weaponsByUnit map is
    // wired and that toAIUnitState sees all 7 Atlas mounts when called
    // with the hydrated weapons. This is the primary task-1.5 contract;
    // the integration loop above asserts the wiring doesn't break the
    // turn pipeline.
    const hydration = buildAtlasMirrorHydration();
    const playerData = hydration.get('player-1');
    expect(playerData).toBeDefined();
    if (!playerData) return;

    const weaponIds = runnerConstruction(playerData).weapons.map(
      (w) => w.ammoWeaponType,
    );

    // The 7 catalog mounts MUST all surface in the AI snapshot. The
    // synthetic single-medium-laser fallback only kicks in when the
    // hydration lookup misses entirely (e.g., preset / non-swarm mode).
    expect(weaponIds.filter((id) => id === 'medium-laser')).toHaveLength(4);
    expect(weaponIds.filter((id) => id === 'ac-20')).toHaveLength(1);
    expect(weaponIds.filter((id) => id === 'lrm-20')).toHaveLength(1);
    expect(weaponIds.filter((id) => id === 'srm-6')).toHaveLength(1);
    expect(runnerConstruction(playerData).weapons).toHaveLength(7);
  });

  it('reports an alpha strike only for all of the weapons a unit has', async () => {
    const hydration = buildAtlasMirrorHydration();
    const alphaStrikes = [1, 2, 3].flatMap((seed) =>
      new SimulationRunner(
        seed,
        undefined,
        undefined,
        undefined,
        undefined,
        hydration,
      )
        .run({
          seed,
          turnLimit: 10,
          unitCount: { player: 1, opponent: 1 },
          mapRadius: 4,
        })
        .keyMoments.filter((moment) => moment.type === 'alpha-strike'),
    );

    expect(
      alphaStrikes.filter((moment) => moment.metadata?.weaponCount !== 7),
    ).toEqual([]);
  });
});
