import type { UnitFamily } from './UnitIndex';

export type UnitSource = 'canonical' | 'custom';

/** A saved library revision must survive JSON and database lookup exactly. */
export function isSavedDesignVersion(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0;
}

/** Stable source identity, independent of an editor's UUID and display name. */
export interface IUnitDefinitionReference {
  readonly source: UnitSource;
  readonly id: string;
  readonly family?: UnitFamily;
  readonly version?: number;
}
