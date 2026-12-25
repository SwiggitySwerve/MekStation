import { INDUSTRIAL_COMPLEX } from '@/constants/scenario/mapPresets';
import { isGameSession } from '@/types/gameplay';

import type { ISimulationConfig } from '../core/types';

import { SeededRandom } from '../core/SeededRandom';
import {
  ScenarioGenerator,
  createDefaultUnitWeights,
  createDefaultTerrainWeights,
} from '../generator';

// =============================================================================
// Procedural map preset terrain wiring
// =============================================================================

describe('ScenarioGenerator preset terrain', () => {
  const buildGenerator = (): ScenarioGenerator =>
    new ScenarioGenerator(
      createDefaultUnitWeights(),
      createDefaultTerrainWeights(),
    );

  it('still produces a valid session when a mapPreset is supplied', () => {
    const generator = buildGenerator();
    const config: ISimulationConfig = {
      seed: 4242,
      turnLimit: 20,
      unitCount: { player: 2, opponent: 2 },
      mapRadius: 7,
      mapPreset: INDUSTRIAL_COMPLEX,
    };

    const session = generator.generate(config, new SeededRandom(config.seed));
    expect(isGameSession(session)).toBe(true);
    expect(session.units.length).toBe(4);
  });

  it('consumes the preset: urban preset terrain contains building hexes', () => {
    const generator = buildGenerator();
    const terrain = generator.generatePresetTerrain(8, INDUSTRIAL_COMPLEX, 909);
    const values = Array.from(terrain.values());
    expect(values.length).toBeGreaterThan(0);
    // The industrial preset's building directive must surface building hexes.
    expect(values.some((t) => t === 'building')).toBe(true);
    // ...and pavement auto-filled around them.
    expect(values.some((t) => t === 'pavement')).toBe(true);
  });
});

// =============================================================================
// PT-003 — Default turn-limit scales by map radius
// =============================================================================
//
// Per `polish-wave-6.2-gaps` (gap #12, closes PT-003): callers that want a
// sane scenario-default turn limit can call `defaultTurnLimit(mapRadius)`.
// r12 stays at 50 (max-pinned at the static floor); r20 becomes 80; r25
// becomes 100. Callers that pass a fixed `turnLimit` through
// `ISimulationConfig.turnLimit` continue to override unchanged.

describe('defaultTurnLimit', () => {
  // Imported lazily so the helper export is exercised through the public
  // index module (mirrors how callers reach it).
  const { defaultTurnLimit } = require('../generator');

  it('returns 50 for r12 (floor pinned)', () => {
    expect(defaultTurnLimit(12)).toBe(50);
  });

  it('returns 80 for r20 (mapRadius * 4)', () => {
    expect(defaultTurnLimit(20)).toBe(80);
  });
});
