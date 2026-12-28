import { ForceRole, FormationLevel } from '../enums';
import { type IForce } from '../Force';

/** A force where only the links the traversals follow are chosen by the test. */
export function force(
  id: string,
  subForceIds: string[] = [],
  unitIds: string[] = [],
): IForce {
  return {
    id,
    name: id,
    parentForceId: undefined,
    subForceIds,
    unitIds,
    forceType: ForceRole.STANDARD,
    formationLevel: FormationLevel.LANCE,
    commanderId: undefined,
    createdAt: '2026-01-26T10:00:00Z',
    updatedAt: '2026-01-26T10:00:00Z',
  };
}

/** The lookup the traversals take. */
export function forceMap(...forces: IForce[]): Map<string, IForce> {
  return new Map(forces.map((f) => [f.id, f]));
}
