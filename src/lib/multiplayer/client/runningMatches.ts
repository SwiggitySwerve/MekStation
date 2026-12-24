/**
 * What a player reads about a running match: who plays and when it was
 * created. The last list stays in this browser, so the page that asks for the
 * password before watching can name its match; it cannot ask the server yet.
 */
import type { ISpectatableMatch } from '@/lib/multiplayer/server/joinableLobbies';

const STORAGE_KEY = 'mekstation:running-matches';

export interface IRunningMatchName {
  /** "Hana vs Gil", every side in order. */
  readonly players: string;
  /** "Created 1:42 AM", with the date when it was not today. */
  readonly created: string;
}

export function runningMatchName({
  sides,
  createdAt,
}: Pick<ISpectatableMatch, 'sides' | 'createdAt'>): IRunningMatchName {
  const created = new Date(createdAt);
  const today = created.toDateString() === new Date().toDateString();
  return {
    players: sides
      .map(({ players, hasAi }) =>
        [...players, ...(hasAi ? ['AI'] : [])].join(', '),
      )
      .join(' vs '),
    created: `Created ${created.toLocaleString('en-US', {
      timeStyle: 'short',
      ...(today ? {} : { dateStyle: 'medium' }),
    })}`,
  };
}

/** Keeps this list in place of the last one. */
export function rememberRunningMatches(
  matches: readonly ISpectatableMatch[],
): void {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(
        matches.map((match) => [match.matchId, runningMatchName(match)]),
      ),
    );
  } catch {
    // A browser without storage only leaves the match unnamed.
  }
}

/** The name of a match from the last list; null for one that was not on it. */
export function recallRunningMatch(matchId: string): IRunningMatchName | null {
  try {
    const list = JSON.parse(
      window.localStorage.getItem(STORAGE_KEY) ?? '[]',
    ) as readonly (readonly [string, IRunningMatchName])[];
    return new Map(list).get(matchId) ?? null;
  } catch {
    return null;
  }
}
