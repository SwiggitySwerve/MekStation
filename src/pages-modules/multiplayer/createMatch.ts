/** Sends the match a player set up to the server. */
import type { MultiplayerTokenState } from '@/lib/multiplayer/client/playerToken';
import type {
  IMatchConfig,
  IMatchUnitBootstrapEntry,
} from '@/lib/multiplayer/server/IMatchStore';

import { objectiveConfig } from '@/components/multiplayer/matchObjective';
import { battleConditions } from '@/constants/scenario/battleConditions';
import {
  type IMatchDraft,
  seatPlayer,
} from '@/lib/multiplayer/client/matchDraft';
import { TerrainPreset } from '@/types/encounter';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import {
  canHideInformation,
  hiddenInformationOf,
} from '@/utils/gameplay/hiddenInformation';
import { minefieldSettingOf } from '@/utils/gameplay/minefields/minefieldSetting';
import { readJson, refusalText, sendRequest } from '@/utils/loadJson';

interface ICreateMatchResponse {
  readonly matchId: string;
  readonly roomCode?: string;
  readonly meta: { readonly roomCode?: string };
}

/** The units for which the server will not start this match. */
interface IRefusedMatch {
  readonly units?: readonly IRefusedUnit[];
}

export interface IRefusedUnit {
  readonly unitId: string;
  readonly error: string;
}

export type CreateMatchResult =
  | { readonly roomCode: string; readonly matchId: string }
  | { readonly refused: readonly IRefusedUnit[] };

/** The battle the draft describes, as the server stores it. */
export function matchConfigOf(draft: IMatchDraft): IMatchConfig {
  const { layout, terrain, board, turnLimit, optionalRules } = draft;
  const minefields = minefieldSettingOf(draft.minefields ?? '');
  const conditions = draft.conditions ?? {};
  return {
    mapRadius: board?.radius ?? draft.mapRadius,
    ...(board
      ? { board }
      : terrain && terrain !== TerrainPreset.Clear
        ? { terrain }
        : {}),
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
 * The seats played here and by the computer. Nothing for the usual match, in
 * which the host has the first seat and every other is an invitation.
 */
function seatChoices(draft: IMatchDraft): {
  readonly hostSlots?: readonly string[];
  readonly aiSlots?: readonly string[];
} {
  const slots = defaultSeats(draft.layout).map(({ slotId }) => slotId);
  const playedBy = (player: string) =>
    slots.filter((slotId) => seatPlayer(draft, slotId) === player);
  const hostSlots = playedBy('here');
  const aiSlots = playedBy('computer');
  if (
    aiSlots.length === 0 &&
    hostSlots.length === 1 &&
    hostSlots[0] === slots[0]
  )
    return {};
  return { hostSlots, ...(aiSlots.length > 0 && { aiSlots }) };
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
  const failed = 'The match could not be created';
  const res = await sendRequest(failed, '/api/multiplayer/matches', {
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
      ...(units && seatChoices(draft)),
    }),
  });
  if (res.status === 400) {
    const refusal = (await res
      .json()
      .catch(() => null)) as IRefusedMatch | null;
    if (refusal?.units) return { refused: refusal.units };
    const read = { status: res.status, json: async () => refusal };
    throw new Error(await refusalText(read, failed));
  }
  const data = await readJson<ICreateMatchResponse>(failed, res);
  const roomCode = data.roomCode ?? data.meta.roomCode;
  if (!roomCode) throw new Error("Server didn't return a room code");
  return { roomCode, matchId: data.matchId };
}
