/**
 * The ledger entry of a training step paid in C-bills. Its id names the pilot,
 * the skill and the rating reached: the page writes it, and the server that
 * stores the campaign takes the experience by it in the same transaction.
 */
import type { IPilotSkills } from '@/types/pilot/PilotInterfaces';

export interface ISkillTraining {
  readonly pilotId: string;
  readonly skill: keyof IPilotSkills;
  /** The rating after the step, one below the pilot's present one. */
  readonly rating: number;
}

const ENTRY = /^tx-training-(.+)-(gunnery|piloting)-(\d+)-\d{4}-\d{2}-\d{2}$/;

export const trainingTransactionId = (
  { pilotId, skill, rating }: ISkillTraining,
  date: Date,
): string =>
  `tx-training-${pilotId}-${skill}-${rating}-${date.toISOString().slice(0, 10)}`;

/** Entries of older saves carry no date and took their experience before. */
export function trainingOfTransaction(id: string): ISkillTraining | undefined {
  const [, pilotId, skill, rating] = ENTRY.exec(id) ?? [];
  if (!pilotId || !skill) return undefined;
  return {
    pilotId,
    skill: skill as keyof IPilotSkills,
    rating: Number(rating),
  };
}
