import { ProtoMechLocation as L } from '@/types/construction/UnitLocation';

import fixture from './fixtures/armor-auto-allocate-java.json';

export type Chassis = 'biped' | 'quad' | 'glider';

export type Case = [
  number,
  Chassis,
  boolean,
  number,
  number,
  number[],
  number[]?,
];

export const CASES = fixture.cases as Case[];

export const JAVA_ORDER = [
  L.HEAD,
  L.TORSO,
  L.RIGHT_ARM,
  L.LEFT_ARM,
  L.LEGS,
  L.MAIN_GUN,
] as const;
