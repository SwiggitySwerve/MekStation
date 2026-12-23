/**
 * Live recovery and inspection of a stopped copy require the same link.
 * A completed battle can outlive its encounter. An existing encounter
 * must always identify this match, including on a settlement retry.
 * @spec openspec/specs/encounter-system/spec.md
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import { EncounterStatus } from '@/types/encounter';
import { GameStatus } from '@/types/gameplay';

interface ISoloEncounterLink {
  readonly gameSessionId?: string | null;
  readonly status: string | null;
}

export enum SoloEncounterLinkIssue {
  MissingEncounter = 'missing-encounter',
  WrongMatch = 'wrong-match',
  WrongStatus = 'wrong-status',
}

export function soloEncounterLinkIssue(
  encounter: ISoloEncounterLink | null,
  matchId: string,
  battleStatus: GameStatus,
): SoloEncounterLinkIssue | null {
  const completed = battleStatus === GameStatus.Completed;
  if (!encounter)
    return completed ? null : SoloEncounterLinkIssue.MissingEncounter;
  if (encounter.gameSessionId !== matchId)
    return SoloEncounterLinkIssue.WrongMatch;
  const expected = completed
    ? EncounterStatus.Completed
    : EncounterStatus.Launched;
  return encounter.status === expected
    ? null
    : SoloEncounterLinkIssue.WrongStatus;
}
