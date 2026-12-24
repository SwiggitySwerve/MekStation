import type { IHexCoordinate } from '@/types/gameplay';

import type { IECMSuite, IElectronicWarfareState } from './types';

import { hexDistance } from '../hexMath';
import { ECM_RADIUS } from './constants';

/** Whether `position` lies within the suite's own reach. */
export function reaches(ecm: IECMSuite, position: IHexCoordinate): boolean {
  return hexDistance(position, ecm.position) <= (ecm.range ?? ECM_RADIUS);
}

export function isInECMBubble(
  position: IHexCoordinate,
  ecmSource: IECMSuite,
): boolean {
  if (!ecmSource.operational || ecmSource.mode !== 'ecm') {
    return false;
  }

  return reaches(ecmSource, position);
}

export function getFriendlyECMSources(
  position: IHexCoordinate,
  teamId: string,
  ewState: IElectronicWarfareState,
): readonly IECMSuite[] {
  return ewState.ecmSuites.filter(
    (ecm) =>
      ecm.teamId === teamId &&
      ecm.mode === 'ecm' &&
      ecm.operational &&
      reaches(ecm, position),
  );
}

export function getEnemyECMSources(
  position: IHexCoordinate,
  teamId: string,
  ewState: IElectronicWarfareState,
): readonly IECMSuite[] {
  return ewState.ecmSuites.filter(
    (ecm) =>
      ecm.teamId !== teamId &&
      ecm.mode === 'ecm' &&
      ecm.operational &&
      reaches(ecm, position),
  );
}

export function getFriendlyECCMSources(
  position: IHexCoordinate,
  teamId: string,
  ewState: IElectronicWarfareState,
): readonly IECMSuite[] {
  return ewState.ecmSuites.filter(
    (ecm) =>
      ecm.teamId === teamId &&
      ecm.mode === 'eccm' &&
      ecm.operational &&
      reaches(ecm, position),
  );
}
