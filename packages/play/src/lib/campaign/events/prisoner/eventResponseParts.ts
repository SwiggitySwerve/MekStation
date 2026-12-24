/** The shape of an answer to a prisoner event, and what an answer is made of. */
import type { PrisonerEffect } from '../../prisoners/effects';

export interface IPrisonerEventResponse {
  readonly id: string;
  readonly label: string;
  /** The cost and the risk, as the player reads them. */
  readonly terms: string;
  readonly effects: readonly PrisonerEffect[];
  /** Further effects on a roll of `inSix` or less on a d6. */
  readonly risk?: {
    readonly inSix: number;
    readonly effects: readonly PrisonerEffect[];
  };
}

export const capacity = (value: number): PrisonerEffect => ({
  type: 'capacity_change',
  value,
});
export const money = (amount: number, description: string): PrisonerEffect => ({
  type: 'financial',
  amount,
  description,
});
export const deaths = (count: number): PrisonerEffect => ({
  type: 'prisoner_casualty',
  count,
});
export const escapes = (percentage: number): PrisonerEffect => ({
  type: 'prisoner_escape',
  percentage,
});
export const MORALE_FALLS: PrisonerEffect = {
  type: 'morale_change',
  value: -1,
};
