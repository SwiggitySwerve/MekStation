import type { IHexCoordinate } from '@/types/gameplay';

import type { IECMSuite, IElectronicWarfareState } from './types';

import { hexDistance } from '../hexMath';
import { ECM_RADIUS } from './constants';

/** Whether `position` lies within the suite's own reach. */
export function reaches(ecm: IECMSuite, position: IHexCoordinate): boolean {
  return hexDistance(position, ecm.position) <= (ecm.range ?? ECM_RADIUS);
}

/** The working suites in `mode` that reach `position`, of the teams asked for. */
function sources(
  position: IHexCoordinate,
  mode: IECMSuite['mode'],
  { ecmSuites }: IElectronicWarfareState,
  ofTeam: (teamId: string) => boolean,
): readonly IECMSuite[] {
  return ecmSuites.filter(
    (ecm) =>
      ofTeam(ecm.teamId) &&
      ecm.mode === mode &&
      ecm.operational &&
      reaches(ecm, position),
  );
}

export function getFriendlyECMSources(
  position: IHexCoordinate,
  teamId: string,
  ewState: IElectronicWarfareState,
): readonly IECMSuite[] {
  return sources(position, 'ecm', ewState, (team) => team === teamId);
}

export function getEnemyECMSources(
  position: IHexCoordinate,
  teamId: string,
  ewState: IElectronicWarfareState,
): readonly IECMSuite[] {
  return sources(position, 'ecm', ewState, (team) => team !== teamId);
}

export function getFriendlyECCMSources(
  position: IHexCoordinate,
  teamId: string,
  ewState: IElectronicWarfareState,
): readonly IECMSuite[] {
  return sources(position, 'eccm', ewState, (team) => team === teamId);
}
