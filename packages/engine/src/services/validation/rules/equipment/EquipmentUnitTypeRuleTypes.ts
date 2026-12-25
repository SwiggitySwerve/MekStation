export interface IValidatableEquipmentItem {
  readonly id: string;
  readonly equipmentId: string;
  readonly name: string;
  readonly location: string;
  readonly flags?: readonly string[];
}
