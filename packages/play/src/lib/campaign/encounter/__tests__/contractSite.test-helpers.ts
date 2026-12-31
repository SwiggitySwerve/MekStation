import type { IBattleSite } from '@/types/campaign/ContractBattle';

import { climateFactsOf } from '@/lib/starmap/climateFacts';
import { loadStarMap } from '@/lib/starmap/starMap';
import { siteProfile } from '@/utils/gameplay/battlefield/climate';
import { GENERATOR_VERSION } from '@/utils/gameplay/battlefield/generate';

/** The first site on Galatea in January 3025, with map number 4711. */
export async function galateaSite(): Promise<IBattleSite> {
  await loadStarMap();
  const facts = climateFactsOf('Galatea', new Date('3025-01-03T00:00:00.000Z'));
  return {
    profile: siteProfile(facts, 1, {}, 8),
    seed: 4711,
    siteNumber: 1,
    generatorVersion: GENERATOR_VERSION,
  };
}
