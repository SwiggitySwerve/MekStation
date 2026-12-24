import type { IActiveProbe, IECMSuite, IElectronicWarfareState } from './types';

export function createEmptyEWState(): IElectronicWarfareState {
  return {
    ecmSuites: [],
    activeProbes: [],
  };
}

export function createEWState(
  ecmSuites: readonly IECMSuite[],
  activeProbes: readonly IActiveProbe[],
): IElectronicWarfareState {
  return { ecmSuites, activeProbes };
}

export function addECMSuite(
  state: IElectronicWarfareState,
  suite: IECMSuite,
): IElectronicWarfareState {
  return {
    ...state,
    ecmSuites: [...state.ecmSuites, suite],
  };
}

export function addActiveProbe(
  state: IElectronicWarfareState,
  probe: IActiveProbe,
): IElectronicWarfareState {
  return {
    ...state,
    activeProbes: [...state.activeProbes, probe],
  };
}
