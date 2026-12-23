import type { RulesLevel } from '@/types/enums/RulesLevel';

/** Labels a catalog supplied before a vehicle or aircraft entered the editor.
 * Its era can span different years and some rules tags have no editor enum.
 */
export interface IUnitPublication {
  readonly year?: number;
  readonly era?: string;
  readonly rulesLevel?: RulesLevel;
  readonly rulesTag?: string;
}

export interface IUnitPublicationSource {
  readonly sourcePublication?: IUnitPublication;
}
