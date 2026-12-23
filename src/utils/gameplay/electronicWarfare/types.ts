import { IHexCoordinate } from '@/types/gameplay';

export type ECMType = 'guardian' | 'angel' | 'clan';

export type ECMMode = 'ecm' | 'eccm' | 'off';

export interface IECMSuite {
  readonly type: ECMType;
  readonly mode: ECMMode;
  readonly operational: boolean;
  readonly entityId: string;
  readonly teamId: string;
  readonly position: IHexCoordinate;
  /** Set only for a suite that reaches less than `ECM_RADIUS`. */
  readonly range?: number;
}

export type ActiveProbeType =
  | 'beagle'
  | 'bloodhound'
  | 'clan-active-probe'
  | 'light-active-probe'
  | 'watchdog-cews'
  | 'nova-cews';

export interface IActiveProbe {
  readonly type: ActiveProbeType;
  readonly operational: boolean;
  readonly entityId: string;
  readonly teamId: string;
  readonly position: IHexCoordinate;
}

/** One ECM suite a unit was built with. */
export interface IECMSuiteMount {
  readonly type: ECMType;
  readonly sourceEquipmentId: string;
  readonly sourceLocation?: string;
  /** Set only when the unit file states a mode; a suite is otherwise on ECM. */
  readonly mode?: ECMMode;
}

/** One active probe a unit was built with. */
export interface IActiveProbeMount {
  readonly type: ActiveProbeType;
  readonly sourceEquipmentId: string;
  readonly sourceLocation?: string;
}

export interface IStealthArmor {
  readonly equipped: boolean;
  readonly entityId: string;
  readonly teamId: string;
}

export interface IECMStatus {
  readonly ecmProtected: boolean;
  readonly ecmDisrupted: boolean;
  readonly electronicsNullified: boolean;
  readonly friendlyECMSources: readonly string[];
  readonly enemyECMSources: readonly string[];
  readonly eccmSources: readonly string[];
}

export interface IStealthModifier {
  readonly modifier: number;
  readonly active: boolean;
  readonly description: string;
}

export interface IElectronicWarfareState {
  readonly ecmSuites: readonly IECMSuite[];
  readonly activeProbes: readonly IActiveProbe[];
}

export type StealthRangeBracket = 'short' | 'medium' | 'long';
