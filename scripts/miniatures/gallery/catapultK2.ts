/**
 * The K2's narrower gun boxes are integral to its own print. Keep the
 * empty collars on the bare hull whenever the stock weapons come off.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';

import {
  CATAPULT_K2,
  collarOwnership,
  kSeriesSockets,
  prepareCatapultCarrier,
  type ICatapultCarrier,
  type ICatapultCandidate,
} from './catapultCarrier';

const carrier: ICatapultCarrier = {
  id: CATAPULT_K2,
  // Only these two conversions have the reviewed shell ordinals.
  reviewed: {
    board: 'a66ce685d3f63a266f127556f48e983e0713e3bf19d55b975371b442254ee558',
    studio: '4ee81c2a3fe51013125b8dd23434369ffafe23e1b5bd6663db4292fa53a69349',
  },
  sockets: () =>
    kSeriesSockets({
      leftSupport: 8,
      rightSupport: 10,
      leftFlange: 26,
      firstLaser: 14,
      style: 'ppc.s2',
    }),
  adjustCuts: collarOwnership,
};

export function prepareCatapultK2(
  asset: IMiniatureAsset,
  stockId: string,
  directory?: string,
): Promise<ICatapultCandidate> {
  return prepareCatapultCarrier(carrier, asset, stockId, directory);
}
