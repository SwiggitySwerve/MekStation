/**
 * Command line overrides for a swarm run obey the config file's validation.
 *
 * @spec openspec/specs/quick-session/spec.md
 */
import * as path from 'path';

import { loadSwarmConfig, parseSwarmArgs } from '../run-simulation-cli';

const CONFIG = path.resolve(
  __dirname,
  '../swarm-configs/duel-3kbv-temperate.json',
);

/** Load the tracked duel config with the given command line flags applied. */
function load(...flags: string[]): ReturnType<typeof loadSwarmConfig> {
  return loadSwarmConfig(CONFIG, parseSwarmArgs(flags).overrides);
}

describe('swarm command line overrides', () => {
  it.each([
    ['--terrain-biome=lava', /lava/],
    ['--tech-base=Martian', /techBase/],
    ['--ai-side-a=reckless', /aiVariant/],
    ['--ai-side-b=reckless', /aiVariant/],
    ['--pilots=clone', /pilotStrategy/],
    ['--pilot-skill-band=legendary', /pilotSkillBand/],
    ['--runs=0', /runs/],
    ['--map-radius=-3', /mapRadius/],
    ['--bv-budget=0', /bvBudget/],
    ['--runs=abc', /runs/],
    ['--runs=3abc', /runs/],
    ['--runs=2.9', /runs/],
    ['--seed=', /seed/],
    ['--bv-budget=lots', /bvBudget/],
    ['--map-radius=wide', /mapRadius/],
  ])('rejects %s as the config file would', (flag, message) => {
    expect(() => load(flag)).toThrow(message);
  });

  it('applies valid overrides to both sides', () => {
    const config = load(
      '--terrain-biome=desert',
      '--tech-base=Clan',
      '--ai-side-a=skirmisher',
      '--pilots=vault',
      '--pilot-skill-band=elite',
      '--runs=3',
    );

    expect(config).toMatchObject({
      runs: 3,
      terrainBiome: 'desert',
      sideA: { techBase: 'Clan', aiVariant: 'skirmisher' },
      sideB: { techBase: 'Clan', aiVariant: 'default' },
    });
    expect(config.sideB).toMatchObject({
      pilotStrategy: 'vault',
      pilotSkillBand: 'elite',
    });
  });
});
