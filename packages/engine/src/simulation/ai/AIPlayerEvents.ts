import type {
  Facing,
  GameEventType,
  IPhysicalDominoStepOutDecisionPayload,
  IMovementStep,
  MovementType,
} from '@/types/gameplay';
import type { AimedLocation } from '@/types/gameplay/CombatLocationTypes';
import type {
  PhysicalAttackINarcPodSelection,
  PhysicalOrderLimb,
  PhysicalAttackType,
} from '@/utils/gameplay/physicalAttacks';

export interface IMovementEvent {
  type: GameEventType.MovementDeclared;
  payload: {
    unitId: string;
    from: { q: number; r: number };
    to: { q: number; r: number };
    facing: number;
    movementType: MovementType;
    /** The unit walks there backwards. */
    backward?: true;
    /** It takes the way round the buildings (`withoutBuildings`). */
    avoidsBuildings?: true;
    /** It is prone and stays so (`staysDown`). */
    staysDown?: true;
    /** It takes the way round the ice (`withoutThinIce`). */
    avoidsIce?: true;
    mpUsed: number;
    heatGenerated: number;
    steps?: readonly IMovementStep[];
  };
}

export interface IAttackEvent {
  type: GameEventType.AttackDeclared;
  payload: {
    attackerId: string;
    targetId: string;
    weapons: readonly string[];
    /** Present when the plan flips the arms to the rear first. */
    flipArms?: true;
    /** Present when the plan turns directional torso mounts first. */
    turnMounts?: readonly { readonly weaponId: string; readonly on: boolean }[];
    /** The feed orders that load the rounds the plan counts on. */
    ammoFeeds?: readonly string[];
    /**
     * Optional per-weapon target override for multi-target fire. When absent,
     * every declared weapon uses `targetId`, preserving the legacy single-target
     * attack event shape.
     */
    weaponTargets?: Readonly<Record<string, string>>;
    /**
     * The firing mode the bot
     * selected for each declared weapon, keyed by weapon id. Present only
     * when the bot's tier enables `weaponModeSelection` and at least one
     * declared weapon is multi-mode; absent (and the combat engine resolves
     * default modes) for the `Green`/`Regular` tiers and single-mode-only
     * fire lists — byte-identical to pre-A2 behavior.
     */
    weaponModes?: Readonly<Record<string, string>>;
    /** Planned trajectory is independent of ammunition and rate-of-fire modes.
     * The session still validates the mount, sight line and spotter. */
    indirectWeaponIds?: readonly string[];
    /**
     * Optional defender-selected AMS mount id keyed by incoming weapon id.
     * When absent, the runner keeps automatic target-side AMS assignment.
     */
    selectedAMSWeaponIds?: Readonly<Record<string, string>>;
    /** Optional per-weapon called-shot declarations keyed by weapon id. */
    calledShots?: Readonly<
      Record<
        string,
        boolean | import('@/types/gameplay/CombatLocationTypes').CalledShot
      >
    >;
    /** Optional per-weapon teammate-assisted called shots keyed by weapon id. */
    teammateCalledShots?: Readonly<Record<string, boolean>>;
    /** The location aimed at, by target. Weapons that may not aim ignore it. */
    aimedLocations?: Readonly<Record<string, AimedLocation>>;
    /** Turn the torso, or a tank's main turret, to this facing before firing. */
    secondaryFacing?: Facing;
    /** Turn a tank's front turret to this facing before firing. */
    frontTurretFacing?: Facing;
  };
}

export interface IRetreatEvent {
  type: GameEventType.RetreatTriggered;
  payload: {
    unitId: string;
    edge: 'north' | 'south' | 'east' | 'west';
    reason: 'crippled' | 'air_support_over';
  };
}

export interface IPhysicalAttackEvent {
  type: GameEventType.PhysicalAttackDeclared;
  payload: {
    attackerId: string;
    targetId: string;
    attackType: PhysicalAttackType;
    limb?: PhysicalOrderLimb;
    twoHandedZweihander?: boolean;
    selectedINarcPod?: PhysicalAttackINarcPodSelection;
    blockerStepOutDecision?: IPhysicalDominoStepOutDecisionPayload;
  };
}
