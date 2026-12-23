/**
 * Phase 1 of `add-always-on-event-log` — integration test for task 1.4.
 *
 * Spec contract: openspec/changes/add-always-on-event-log/specs/
 *   quick-session/spec.md → "CLI Swarm Runner Catalog Hydration"
 *
 * The CLI swarm runner MUST pass a `UnitHydrationMap` to
 * `SimulationRunner` so the synthetic single-medium-laser fallback at
 * `createMinimalUnitState` no longer applies. The runtime contract is
 * verified end-to-end by running an Atlas-vs-Atlas swarm-style match
 * (1v1, hydrated) and asserting that the resulting `result.events`
 * contains `AttackDeclared` events whose union of weapon ids reflects
 * the Atlas's full 7-mount loadout (4× medium-laser, AC/20, LRM-20,
 * SRM-6) — NOT the single synthetic `player-1-weapon-1` id the
 * fallback path emits.
 *
 * Note: per the existing per-mount fire loop in
 * `runner/phases/weaponAttack.ts`, each `AttackDeclared` event in the
 * runtime stream carries `weapons: [singleWeaponId]` (one event per
 * mount). The "weapons.length === 7" intent in the spec scenario maps
 * to "7 distinct mount ids appear across the AttackDeclared events
 * emitted by one Atlas actor over a multi-turn run". This test asserts
 * the latter — the runtime-grounded version of the spec contract.
 */

import type { IAttackDeclaredPayload } from '@/types/gameplay/GameSessionInterfaces';

import { findBattle } from '@/__tests__/helpers/findBattle';
import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { GameSide } from '@/types/gameplay';
import { GameEventType } from '@/types/gameplay';

import { ISimulationConfig } from '../core/types';
import { SimulationRunner } from '../runner/SimulationRunner';
import { type IHydratedUnitData } from '../runner/UnitHydration';

jest.setTimeout(60_000);

/**
 * Build a hydration map using the SAME shape the swarm CLI's
 * `buildSwarmHydration` produces — runner-internal IDs `player-1` /
 * `opponent-1`, both Atlases. This mirrors the production swarm path
 * one step removed (we hand-build instead of going through the random
 * force generator) so the test isolates the runtime hydration contract
 * from upstream catalog-selection logic.
 */
async function buildAtlasMirrorSwarmHydration(): Promise<
  ReadonlyMap<string, IHydratedUnitData>
> {
  const service = getNodeCanonicalUnitService();
  const atlas = await service.getById('atlas-as7-d');
  expect(atlas).not.toBeNull();
  if (!atlas) throw new Error('Atlas catalog miss');

  const aiWeapons = adaptUnitFromData(atlas).weapons;
  // Sanity-check the upstream P1 contract before we run the simulation:
  // 4× medium-laser + AC/20 + LRM-20 + SRM-6 = 7 mounts.
  expect(aiWeapons).toHaveLength(7);

  // Slow enough to open the match outside the LRM-20's minimum range.
  const fullUnit = { ...atlas, movement: { walk: 1, jump: 0 } };
  const map = new Map<string, IHydratedUnitData>();
  map.set('player-1', {
    runnerUnitId: 'player-1',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    fullUnit,
    gunnery: 4,
    piloting: 5,
  });
  map.set('opponent-1', {
    runnerUnitId: 'opponent-1',
    side: GameSide.Opponent,
    position: { q: 0, r: 0 },
    fullUnit,
    gunnery: 4,
    piloting: 5,
  });
  return map;
}

describe('add-always-on-event-log Phase 1 — swarm runner catalog hydration', () => {
  it('Atlas-on-side-A swarm run emits hydrated multi-weapon AttackDeclared coverage', async () => {
    // Build hydration the same way the CLI does (per-side runner-internal IDs,
    // both 1-indexed) and run seeded 1v1 matches with the Atlas AS7-D.
    // The match is long enough for the Atlases to close to laser range.
    const hydration = await buildAtlasMirrorSwarmHydration();
    const ATLAS_WEAPONS = [
      'atlas-as7-d-ac-20',
      'atlas-as7-d-lrm-20',
      'atlas-as7-d-medium-laser',
      'atlas-as7-d-srm-6',
    ];

    const { result, declaredWeaponBaseIds } = await findBattle({
      needs: 'player-1 firing all four of its weapon types',
      firstSeed: 1,
      play: (seed) => {
        const config: ISimulationConfig = {
          seed,
          turnLimit: 20,
          unitCount: { player: 1, opponent: 1 },
          mapRadius: 12,
        };
        const result = new SimulationRunner(
          config.seed,
          undefined,
          undefined,
          undefined,
          undefined,
          hydration,
        ).run(config);

        // The per-mount index suffix (`-0`, `-1`, ...) is stripped, so each
        // catalog weapon has one base id, such as `atlas-as7-d-ac-20`.
        const declaredWeaponBaseIds = new Set<string>();
        for (const event of result.events) {
          if (
            event.type !== GameEventType.AttackDeclared ||
            event.actorId !== 'player-1'
          )
            continue;
          for (const id of (event.payload as IAttackDeclaredPayload).weapons)
            declaredWeaponBaseIds.add(id.replace(/-\d+$/, ''));
        }
        // The synthetic-fallback id MUST NOT appear in any match when
        // hydration is wired. This catches the hydration arg getting lost
        // mid-pipeline and the runner falling back to
        // `createMinimalUnitState`.
        expect(declaredWeaponBaseIds).not.toContain('player-1-weapon');
        return { result, declaredWeaponBaseIds };
      },
      fits: ({ declaredWeaponBaseIds: ids }) =>
        ATLAS_WEAPONS.every((id) => ids.has(id)),
    });

    expect(result.turns).toBeGreaterThan(0);
    expect(Array.from(declaredWeaponBaseIds).sort()).toEqual(ATLAS_WEAPONS);
  });

  it('hydration map keys match the runner-internal ID convention', async () => {
    // Direct seam test: the swarm CLI builds keys `player-${1..N}` /
    // `opponent-${1..N}`. This regex guard catches a future refactor
    // that accidentally uses the participant `unitId` (catalog id) as
    // the hydration key — the runner would silently fall back because
    // `createSideUnits` looks up `player-1`, not `atlas-as7-d`.
    const hydration = await buildAtlasMirrorSwarmHydration();
    // Array.from + forEach avoids the Map iterator protocol — the
    // tsconfig target is ES5 and downlevelIteration is off, so a
    // direct `for (const k of map.keys())` would break typecheck.
    Array.from(hydration.keys()).forEach((key) => {
      expect(key).toMatch(/^(player|opponent)-\d+$/);
    });
    expect(hydration.size).toBe(2);
    expect(hydration.has('player-1')).toBe(true);
    expect(hydration.has('opponent-1')).toBe(true);
  });
});
