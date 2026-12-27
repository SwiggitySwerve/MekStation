import type {
  IHexCoordinate,
  IUnitGameState,
  RangeBracket,
} from '@/types/gameplay';

type C3NetworkType = 'master-slave' | 'improved' | 'nova';

export type C3UnitRole = 'master' | 'slave' | 'c3i' | 'nova';

export type C3EquipmentNetworkFormationDenialReason =
  | 'ambiguous-unit-equipment'
  | 'multiple-master-units'
  | 'oversized-master-slave-network'
  | 'incomplete-master-slave-network'
  | 'oversized-c3i-network'
  | 'insufficient-c3i-members'
  | 'oversized-nova-network'
  | 'insufficient-nova-members';

/** Source-backed mounted C3 equipment projected into combat state. */
export interface IC3EquipmentMountState {
  /** Network role implied by the mounted C3 equipment. */
  readonly role: C3UnitRole;
  /** Original catalog/full-unit equipment id or critical-slot label. */
  readonly sourceEquipmentId: string;
  /** Mount location when the catalog source provides one. */
  readonly sourceLocation?: string;
  /** Boosted C3 variants retain their explicit equipment distinction. */
  readonly boosted?: boolean;
}

export interface IC3EquipmentNetworkFormationDenial {
  readonly teamId: string;
  readonly reason: C3EquipmentNetworkFormationDenialReason;
  readonly unitIds: readonly string[];
  readonly roles: readonly C3UnitRole[];
  readonly message: string;
}

export interface IC3NetworkUnit {
  readonly entityId: string;
  /** Team/player ID */
  readonly teamId: string;
  readonly role: C3UnitRole;
  readonly position: IHexCoordinate;
  /** Whether the unit is operational (not destroyed) */
  readonly operational: boolean;
  /**
   * Whether this unit's C3 is disrupted by ECM.
   * {@link resolveC3ECMDisruption} returns a status map, which the state
   * hydration copies here; {@link updateC3UnitECMStatus} sets one member.
   */
  readonly ecmDisrupted: boolean;
  /** Members whose line to this one crosses enemy ECM; worked out per shot. */
  readonly cutFrom?: readonly string[];
  /**
   * The unit this one links up to. Named only in a company network, where
   * there is more than one master; its head names none.
   */
  readonly masterId?: string;
}

export interface IC3Network {
  /** Unique network ID */
  readonly networkId: string;
  readonly type: C3NetworkType;
  /** Team that owns this network */
  readonly teamId: string;
  readonly members: readonly IC3NetworkUnit[];
}

export interface IC3NetworkState {
  /** All active C3 networks on the battlefield */
  readonly networks: readonly IC3Network[];
  /**
   * The networks as they would be with no ECM on the field. Set only when the
   * battle plays the Core house rule, under which a jammed link still helps.
   */
  readonly withoutEcm?: readonly IC3Network[];
}

export interface IC3EquipmentNetworkFormationResult {
  readonly state?: IC3NetworkState;
  readonly denials: readonly IC3EquipmentNetworkFormationDenial[];
}

export interface IC3TargetingResult {
  readonly benefitApplied: boolean;
  /** Best range bracket found across network */
  readonly bestBracket: RangeBracket;
  /** Entity ID of the unit providing the best range */
  readonly spotterId: string | null;
  /** Distance from spotter to target */
  readonly spotterRange: number | null;
  /** Enemy ECM jams the spotter's data: the Core rule halves the help. */
  readonly underEcm?: true;
  readonly denialReason: string | null;
}

/** Optional rule hooks that constrain C3 target data sharing. */
export interface IC3TargetingOptions {
  /** Live ground-map endpoints. Legacy network-only calculations have point positions. */
  readonly units?: Readonly<Record<string, IUnitGameState>>;
  readonly targetId?: string;
  /**
   * When true, non-attacker C3 spotters must have target line of sight before
   * their range bracket can improve the attack.
   */
  readonly requireSpotterTargetLineOfSight?: boolean;
  /** Caller-provided LOS predicate for the candidate C3 spotter. */
  readonly spotterHasTargetLineOfSight?: (spotter: IC3NetworkUnit) => boolean;
}

/** Maximum units in a C3 Master/Slave network */
export const C3_MASTER_SLAVE_MAX_UNITS = 4;

/** Maximum units in a company network (MegaMek 48fcb2f64 Entity.java:257) */
export const C3_COMPANY_MAX_UNITS = 12;

/** Links one master computer runs (Entity.java:7699-7724) */
export const C3_LINKS_PER_COMPUTER = 3;

/** Maximum units in a C3i (Improved) network */
export const C3I_MAX_UNITS = 6;

/** Maximum units in a Nova CEWS network */
export const C3_NOVA_MAX_UNITS = 3;
