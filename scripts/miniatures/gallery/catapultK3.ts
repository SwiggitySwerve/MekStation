/**
 * The K3 carries level ER PPCs on its own closed housings.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';

import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';

import {
  CATAPULT_K3,
  collarOwnership,
  kSeriesSockets,
  prepareCatapultCarrier,
  type ICatapultCarrier,
  type ICatapultCandidate,
} from './catapultCarrier';

const carrier: ICatapultCarrier = {
  id: CATAPULT_K3,
  reviewed: {
    board: '1cd12ce76bee4deff1062eaebb53ddb22c1653210290f233cd95f0baf85f45d1',
    studio: 'cd515eea2e98d0334a830cb07fd8817419c6aea8849a3a9482fe5d5332bb0724',
  },
  sockets(level) {
    // A shell at the waist splits in the board mesh. The housings keep
    // their ordinals, but every removable tube and flange moves by one.
    const offset = level === MountLevel.Board ? 1 : 0;
    return kSeriesSockets({
      leftSupport: 7,
      rightSupport: 9,
      leftFlange: 27 + offset,
      firstLaser: 14 + offset,
      style: 'ppc.er.s2',
    });
  },
  adjustCuts: collarOwnership,
};

export function prepareCatapultK3(
  asset: IMiniatureAsset,
  stockId: string,
  directory?: string,
): Promise<ICatapultCandidate> {
  return prepareCatapultCarrier(carrier, asset, stockId, directory);
}
