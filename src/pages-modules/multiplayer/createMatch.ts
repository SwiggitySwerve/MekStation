/** Sends the match a player set up to the server. */
import type { IMatchDraft } from '@/lib/multiplayer/client/matchDraft';
import type { MultiplayerTokenState } from '@/lib/multiplayer/client/playerToken';
import type {
  IMatchConfig,
  IMatchUnitBootstrapEntry,
} from '@/lib/multiplayer/server/IMatchStore';

import { objectiveConfig } from '@/components/multiplayer/matchObjective';
import { battleConditions } from '@/constants/scenario/battleConditions';
import {
  canHideInformation,
  hiddenInformationOf,
} from '@/utils/gameplay/hiddenInformation';
import { minefieldSettingOf } from '@/utils/gameplay/minefields/minefieldSetting';

interface ICreateMatchResponse {
  readonly roomCode?: string;
  readonly meta: { readonly roomCode?: string };
}

/** Why the server will not start this match, and at which units. */
interface IRefusedMatch {
  readonly error?: string;
  readonly units?: readonly IRefusedUnit[];
}

export interface IRefusedUnit {
  readonly unitId: string;
  readonly error: string;
}

export type CreateMatchResult =
  | { readonly roomCode: string }
  | { readonly refused: readonly IRefusedUnit[] };

/** The battle the draft describes, as the server stores it. */
export function matchConfigOf(draft: IMatchDraft): IMatchConfig {
  const { layout, mapRadius, turnLimit, optionalRules } = draft;
  const minefields = minefieldSettingOf(draft.minefields ?? '');
  const conditions = draft.conditions ?? {};
  return {
    mapRadius,
    turnLimit,
    ...hiddenInformationOf(
      canHideInformation(layout) ? (draft.hiddenInformation ?? '') : '',
    ),
    ...(optionalRules.length > 0 ? { optionalRules } : {}),
    ...objectiveConfig(draft),
    ...(minefields ? { minefields } : {}),
    // Nothing is sent when the host chose nothing.
    ...(Object.keys(conditions).length > 0
      ? { environmentalConditions: battleConditions(conditions) }
      : {}),
  };
}

/**
 * Creates the match. Without units each player chooses their own in the
 * lobby, which the server asks for when information is hidden.
 */
export async function createMatch(
  draft: IMatchDraft,
  session: MultiplayerTokenState,
  units?: readonly IMatchUnitBootstrapEntry[],
): Promise<CreateMatchResult> {
  const res = await fetch('/api/multiplayer/matches', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.wireToken}`,
    },
    body: JSON.stringify({
      config: matchConfigOf(draft),
      layout: draft.layout,
      displayName: draft.displayName ?? session.displayName,
      unitBootstrap: units,
    }),
  });
  if (!res.ok) {
    const data = (await res.json()) as IRefusedMatch;
    if (data.units) return { refused: data.units };
    throw new Error(data.error ?? 'The match could not be created. Try again.');
  }
  const data = (await res.json()) as ICreateMatchResponse;
  const roomCode = data.roomCode ?? data.meta.roomCode;
  if (!roomCode) throw new Error("Server didn't return a room code");
  return { roomCode };
}
