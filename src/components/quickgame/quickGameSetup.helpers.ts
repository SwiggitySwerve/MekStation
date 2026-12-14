import type { IQuickGameUnitRequest } from '@/types/quickgame';

import { resolveQuickGameDefinitionBV } from '@/stores/quickGameBV';

import locustLct1V from '../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json';
import shadowHawkShd2H from '../../../public/data/units/battlemechs/1-age-of-war/standard/Shadow Hawk SHD-2H.json';
import atlasAs7D from '../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import hunchbackHbk4G from '../../../public/data/units/battlemechs/2-star-league/standard/Hunchback HBK-4G.json';
import wolverineWvr6R from '../../../public/data/units/battlemechs/2-star-league/standard/Wolverine WVR-6R.json';
import marauderMad3R from '../../../public/data/units/battlemechs/3-succession-wars/standard/Marauder MAD-3R.json';

interface DemoUnitDefinition {
  readonly id: string;
  readonly chassis: string;
  readonly model: string;
  readonly tonnage: number;
}

interface DemoUnitArmorProfile {
  readonly maxArmor: Record<string, number>;
  readonly maxStructure: Record<string, number>;
}

export function buildQuickGameDemoUnit(
  definition: DemoUnitDefinition,
  profile: DemoUnitArmorProfile,
): IQuickGameUnitRequest {
  const variant = definition.model ?? '';
  const name = variant
    ? `${definition.chassis} ${variant}`
    : definition.chassis;
  return {
    sourceUnitId: definition.id,
    name,
    chassis: definition.chassis,
    variant,
    bv: resolveQuickGameDefinitionBV(definition),
    tonnage: definition.tonnage,
    gunnery: 4,
    piloting: 5,
    maxArmor: { ...profile.maxArmor },
    maxStructure: { ...profile.maxStructure },
  };
}

export const DEMO_UNITS: IQuickGameUnitRequest[] = [
  buildQuickGameDemoUnit(atlasAs7D, {
    maxArmor: {
      head: 9,
      ct: 47,
      lt: 32,
      rt: 32,
      la: 34,
      ra: 34,
      ll: 41,
      rl: 41,
    },
    maxStructure: {
      head: 3,
      ct: 31,
      lt: 21,
      rt: 21,
      la: 17,
      ra: 17,
      ll: 21,
      rl: 21,
    },
  }),
  buildQuickGameDemoUnit(marauderMad3R, {
    maxArmor: {
      head: 9,
      ct: 30,
      lt: 24,
      rt: 24,
      la: 24,
      ra: 24,
      ll: 25,
      rl: 25,
    },
    maxStructure: {
      head: 3,
      ct: 23,
      lt: 16,
      rt: 16,
      la: 12,
      ra: 12,
      ll: 16,
      rl: 16,
    },
  }),
  buildQuickGameDemoUnit(wolverineWvr6R, {
    maxArmor: {
      head: 9,
      ct: 25,
      lt: 18,
      rt: 18,
      la: 16,
      ra: 16,
      ll: 22,
      rl: 22,
    },
    maxStructure: {
      head: 3,
      ct: 18,
      lt: 13,
      rt: 13,
      la: 9,
      ra: 9,
      ll: 13,
      rl: 13,
    },
  }),
  buildQuickGameDemoUnit(locustLct1V, {
    maxArmor: { head: 4, ct: 8, lt: 6, rt: 6, la: 4, ra: 4, ll: 4, rl: 4 },
    maxStructure: {
      head: 3,
      ct: 6,
      lt: 5,
      rt: 5,
      la: 3,
      ra: 3,
      ll: 4,
      rl: 4,
    },
  }),
  buildQuickGameDemoUnit(hunchbackHbk4G, {
    maxArmor: {
      head: 9,
      ct: 26,
      lt: 18,
      rt: 18,
      la: 16,
      ra: 16,
      ll: 20,
      rl: 20,
    },
    maxStructure: {
      head: 3,
      ct: 16,
      lt: 12,
      rt: 12,
      la: 8,
      ra: 8,
      ll: 12,
      rl: 12,
    },
  }),
  buildQuickGameDemoUnit(shadowHawkShd2H, {
    maxArmor: {
      head: 9,
      ct: 23,
      lt: 18,
      rt: 18,
      la: 16,
      ra: 16,
      ll: 16,
      rl: 16,
    },
    maxStructure: {
      head: 3,
      ct: 18,
      lt: 13,
      rt: 13,
      la: 9,
      ra: 9,
      ll: 13,
      rl: 13,
    },
  }),
];
