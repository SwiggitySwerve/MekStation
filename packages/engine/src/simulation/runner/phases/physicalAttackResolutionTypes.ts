import type {
  IEnvironmentalConditions,
  IGameEvent,
  IGameState,
  IHexGrid,
  IPhysicalDominoStepOutDecisionPayload,
} from '@/types/gameplay';
import type { CriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import type { D6Roller } from '@/utils/gameplay/diceTypes';
import type { computeResolvedPhysicalDisplacementOutcome } from '@/utils/gameplay/gameSessionPhysicalDisplacement';
import type {
  IPhysicalAttackInput,
  PhysicalAttackINarcPodSelection,
  PhysicalAttackLimb,
  PhysicalAttackType,
  resolvePhysicalAttack,
} from '@/utils/gameplay/physicalAttacks';

type PhysicalAttackResult = ReturnType<typeof resolvePhysicalAttack>;
export type PhysicalAttackUnit = IGameState['units'][string];
export type PhysicalDisplacementOutcome = ReturnType<
  typeof computeResolvedPhysicalDisplacementOutcome
>;
export type PhysicalDisplacement =
  PhysicalDisplacementOutcome['displacements'][number];

interface PhysicalAttackResolutionBaseOptions {
  readonly grid?: IHexGrid;
  readonly events: IGameEvent[];
  readonly gameId: string;
  readonly unitId: string;
  readonly unit: PhysicalAttackUnit;
  readonly target: PhysicalAttackUnit;
  readonly attackType: PhysicalAttackType;
  readonly attackInput: IPhysicalAttackInput;
  readonly result: PhysicalAttackResult;
  readonly d6Roller: D6Roller;
  readonly optionalRules?: readonly string[];
  readonly manifestsByUnit?: Map<string, CriticalSlotManifest>;
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly effectiveLimb?: PhysicalAttackLimb;
  readonly declaredTwoHandedZweihander: boolean;
  readonly selectedINarcPod?: PhysicalAttackINarcPodSelection;
  readonly blockerStepOutDecision?: IPhysicalDominoStepOutDecisionPayload;
  readonly targetHasINarcPods: boolean;
}

export type PhysicalAttackResolutionOptions =
  PhysicalAttackResolutionBaseOptions & {
    readonly state: IGameState;
  };
