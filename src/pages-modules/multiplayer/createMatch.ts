/** Sends the match a player set up to the server. */
import type { MultiplayerTokenState } from '@/lib/multiplayer/client/playerToken';
import type {
  IMatchConfig,
  IMatchUnitBootstrapEntry,
} from '@/lib/multiplayer/server/IMatchStore';

import { objectiveConfig } from '@/components/multiplayer/matchObjective';
import { battleConditions } from '@/constants/scenario/battleConditions';
import {
  hostSeats,
  type IMatchDraft,
  playedBoard,
  playedUnits,
  seatLayout,
  seatPlayer,
} from '@/lib/multiplayer/client/matchDraft';
import { TerrainPreset } from '@/types/encounter';
import { defaultSeats } from '@/types/multiplayer/Lobby';
import { hiddenInformationOf } from '@/utils/gameplay/hiddenInformation';
import { minefieldSettingOf } from '@/utils/gameplay/minefields/minefieldSetting';
import {
  NoAnswerError,
  readJson,
  refusalText,
  sendRequest,
} from '@/utils/loadJson';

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
  const { terrain, mapNumber, turnLimit, optionalRules } = draft;
  const board = playedBoard(draft);
  const minefields = minefieldSettingOf(draft.minefields ?? '');
  const conditions = draft.conditions ?? {};
  return {
    mapRadius: board?.radius ?? draft.mapRadius,
    ...(board
      ? { board }
      : terrain && terrain !== TerrainPreset.Clear
        ? { terrain, ...(mapNumber && { mapNumber }) }
        : {}),
    turnLimit,
    ...hiddenInformationOf(draft.hiddenInformation ?? ''),
    ...(optionalRules.length > 0 ? { optionalRules } : {}),
    ...objectiveConfig(draft),
    ...(minefields ? { minefields } : {}),
    ...(playedUnits(draft) > 1 && { unitsPerPlayer: playedUnits(draft) }),
    // Nothing is sent when the host chose nothing.
    ...(Object.keys(conditions).length > 0
      ? { environmentalConditions: battleConditions(conditions) }
      : {}),
  };
}

/**
 * The battle as the server is asked for it. It says that the board was
 * generated, for the dry starts, and not how: `origin` stays in the draft. The
 * check needs the generator's code, so it loads for such a map only.
 */
async function sentConfig(
  draft: IMatchDraft,
  failed: string,
): Promise<IMatchConfig> {
  const config = matchConfigOf(draft);
  if (!config.board || !draft.origin) return config;
  const { isGeneratedBoard } =
    await import('@/utils/gameplay/battlefield/origin').catch(() => {
      throw new NoAnswerError(failed);
    });
  return isGeneratedBoard(draft) ? { ...config, onGeneratedMap: true } : config;
}

/**
 * The seats played here and by the computer. Nothing for the usual match, in
 * which the host has the first seats and every other is an invitation.
 */
function seatChoices(draft: IMatchDraft): {
  readonly hostSlots?: readonly string[];
  readonly aiSlots?: readonly string[];
} {
  const slots = defaultSeats(seatLayout(draft)).map(({ slotId }) => slotId);
  const playedBy = (player: string) =>
    slots.filter((slotId) => seatPlayer(draft, slotId) === player);
  const hostSlots = playedBy('here');
  const aiSlots = playedBy('computer');
  if (aiSlots.length === 0 && hostSlots.join() === hostSeats(draft).join())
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
  const config = await sentConfig(draft, failed);
  const res = await sendRequest(failed, '/api/multiplayer/matches', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${session.wireToken}`,
    },
    body: JSON.stringify({
      config,
      layout: seatLayout(draft),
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
