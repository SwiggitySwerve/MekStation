import type {
  IEnvironmentalConditions,
  IMovementRangeHex,
} from '@/types/gameplay';
import type { IStandUpRuleOptions } from '@/utils/gameplay/standUpRules';

export interface IMovementProjectionRuleOptions extends IStandUpRuleOptions {
  readonly environmentalConditions?: IEnvironmentalConditions;
  /**
   * True when the unit already completed a standalone successful stand-up
   * (`UnitStood`) in the current Movement phase and has not yet consumed it
   * (MegaMek 48fcb2f64 `GetUpStep.java:62-63`, `TurnStep.java:78`,
   * `MoveStep.java:575`).
   */
  readonly hasJustStood?: boolean;
}

export type StandUpProjection = Pick<
  IMovementRangeHex,
  | 'standUpRequired'
  | 'standUpMode'
  | 'standUpCost'
  | 'standUpPsrRequired'
  | 'standUpPsrReason'
  | 'standUpPsrTargetNumber'
  | 'standUpPsrModifier'
  | 'standUpPsrModifierDetails'
  | 'standUpPsrImpossibleReason'
  | 'standUpPsrAutomaticSuccessReason'
>;

export type HullDownExitProjection = Pick<
  IMovementRangeHex,
  'hullDownExitRequired' | 'hullDownExitCost'
>;

export type ReservedProjectionApplier = (
  movementHex: IMovementRangeHex,
) => IMovementRangeHex;
