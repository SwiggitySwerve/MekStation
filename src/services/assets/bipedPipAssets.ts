/**
 * @spec openspec/specs/record-sheet-export/spec.md
 * Only an absent pattern selects generation. A failed local fetch is a load error.
 */
import manifest from '../../../config/mm-data-assets.json';
import { expandPattern } from './mmDataPatterns.cjs';

export const LOCATION_TO_PIP_NAME: Record<string, string> = {
  HD: 'Head',
  CT: 'CT',
  LT: 'LT',
  RT: 'RT',
  LA: 'LArm',
  RA: 'RArm',
  LL: 'LLeg',
  RL: 'RLeg',
  FLL: 'FLL',
  FRL: 'FRL',
  RLL: 'RLL',
  RRL: 'RRL',
  CL: 'CL',
};

export const PIPS_BASE_PATH = '/record-sheets/biped_pips';

const bipedPips = new Set(
  manifest.patterns.biped_pips
    .flatMap(expandPattern)
    .map((file) => `${PIPS_BASE_PATH}/${file}`),
);

export function hasBipedPipAsset(path: string): boolean {
  return bipedPips.has(path);
}
