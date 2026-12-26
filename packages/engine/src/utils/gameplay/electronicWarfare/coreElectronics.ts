import type { IGameState } from '@/types/gameplay';

import {
  CORE_PROBE_ECM,
  CORE_PROBE_SMOKE,
  usesCoreC3UnderEcm,
} from '../coreRules';

/**
 * What the opening adds to the battle's first state for the Core house rules
 * about C3 and active probes: `c3Network/stateHydration.ts`,
 * `toHit/probeRelief.ts` and `ghostTargets.ts` read them there.
 */
export function seedCoreElectronics(
  optionalRules: readonly string[] | undefined,
): Pick<IGameState, 'coreC3UnderEcm' | 'coreProbeSmoke' | 'coreProbeEcm'> {
  return {
    ...(usesCoreC3UnderEcm(optionalRules) && { coreC3UnderEcm: true }),
    ...(optionalRules?.includes(CORE_PROBE_SMOKE) && { coreProbeSmoke: true }),
    ...(optionalRules?.includes(CORE_PROBE_ECM) && { coreProbeEcm: true }),
  };
}
