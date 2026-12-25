import type { IJumpShip } from './JumpShipUnitHandler.types';

import { getRawTagNumber } from './unitHandlerShared';

export function parseKFDrive(
  rawTags: Record<string, string | string[]>,
  tonnage: number,
  hasLithiumFusion: boolean,
): IJumpShip['kfDrive'] {
  const rating =
    getRawTagNumber(rawTags, 'kfrating') || Math.ceil(tonnage / 10000);
  const integrityPoints = getRawTagNumber(rawTags, 'kfintegrity') || 4;
  const hasDriveCore = true;

  return { rating, integrityPoints, hasDriveCore, hasLithiumFusion };
}
