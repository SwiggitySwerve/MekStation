/**
 * The map of a lobby. A preset is drawn from its number. A board is too large
 * to come with every change of the lobby, which carries its hash instead: who
 * takes part reads the board once for each hash.
 */
import { useEffect, useState } from 'react';

import type { IImportedBoard } from '@/types/encounter';
import type { ILobbyUpdated } from '@/types/multiplayer/Protocol';

import { DeploymentZonePreview } from '@/components/gameplay/DeploymentZonePreview';
import { Button, LoadingState, Notice } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import { TerrainPreset } from '@/types/encounter';
import { isAtHomeDoor } from '@/utils/browserPage';
import { sizeOfMap } from '@/utils/gameplay/boardShape';
import { importedBoardSchema } from '@/utils/gameplay/importedBoard';
import { loadJson } from '@/utils/loadJson';

type LobbyMatch = NonNullable<ILobbyUpdated['match']>;

const FAILED = 'The map could not be read';

/** The boards read in this visit, by match and hash. */
const boards = new Map<string, IImportedBoard>();

/** The board of the match, if it is still the one the lobby names. */
async function readBoard(
  matchId: string,
  hash: string,
  wireToken: string,
  signal: AbortSignal,
): Promise<IImportedBoard> {
  const [meta, { hashHexes }] = await Promise.all([
    loadJson<{ readonly meta?: { readonly config?: { board?: unknown } } }>(
      FAILED,
      `/api/multiplayer/matches/${encodeURIComponent(matchId)}`,
      { headers: { Authorization: `Bearer ${wireToken}` }, signal },
    ),
    // It brings the map generator's code, so only a lobby with a board has it.
    import('@/utils/gameplay/battlefield/origin'),
  ]);
  const board = importedBoardSchema.parse(meta.meta?.config?.board);
  if (hashHexes(board) !== hash) throw new Error(FAILED);
  return board;
}

/** The board once it is read, and what to do when it could not be. */
function useLobbyBoard(
  matchId: string,
  hash: string,
  wireToken: string | undefined,
): { readonly board?: IImportedBoard; readonly retry?: () => void } {
  const key = `${matchId} ${hash}`;
  const [failed, setFailed] = useState<string>();
  const [, setRead] = useState<string>();
  const board = boards.get(key);
  const isWanted = !board && failed !== key && !!wireToken;
  useEffect(() => {
    if (!isWanted || !wireToken) return;
    // An answer for a map that was replaced meanwhile comes too late.
    const request = new AbortController();
    readBoard(matchId, hash, wireToken, request.signal).then(
      (read) => {
        if (request.signal.aborted) return;
        boards.set(key, read);
        setRead(key);
      },
      () => {
        if (!request.signal.aborted) setFailed(key);
      },
    );
    return () => request.abort();
  }, [isWanted, key, matchId, hash, wireToken]);
  return {
    board,
    retry: failed === key ? () => setFailed(undefined) : undefined,
  };
}

function BoardMap({
  matchId,
  hash,
  wireToken,
  draw,
}: {
  readonly matchId: string;
  readonly hash: string;
  readonly wireToken: string | undefined;
  readonly draw: (board: IImportedBoard) => React.ReactElement;
}): React.ReactElement {
  const { board, retry } = useLobbyBoard(matchId, hash, wireToken);
  if (board) return draw(board);
  if (retry)
    return (
      <Notice
        action={
          <Button type="button" variant="secondary" onClick={retry}>
            Try Again
          </Button>
        }
      >
        {FAILED}.
      </Notice>
    );
  return <LoadingState message="Drawing the map" />;
}

export function LobbyMap({
  matchId,
  match,
  sides,
  takesPart,
  wireToken,
}: {
  readonly matchId: string;
  readonly match: LobbyMatch;
  /** How many sides the seats are on. */
  readonly sides: number;
  /** The host, or a player with a seat: the server tells nobody else. */
  readonly takesPart: boolean;
  readonly wireToken?: string;
}): React.ReactElement | null {
  const [atDoor] = useState(isAtHomeDoor);
  const { terrain, mission, boardHash } = match;
  const draw = (board?: IImportedBoard) => (
    <DeploymentZonePreview
      size={sizeOfMap({ radius: match.mapRadius, board })}
      preset={terrain ?? TerrainPreset.Clear}
      mapNumber={match.mapNumber}
      mission={mission}
      board={board}
      // The lobby says only that something is hidden; every level of
      // it starts the sides on the same row.
      hiddenInformation={match.hiddenInformation ? 'exact' : null}
      serverStarts={sides > 2 ? 'none' : 'compass'}
    />
  );
  if (boardHash)
    return (
      <Disclosure title="Map" frame="box" open className="max-w-xl">
        {atDoor || !takesPart ? (
          <p className="text-text-theme-secondary text-sm">
            {atDoor
              ? 'You see the map when the battle starts.'
              : 'Take a seat to see the map.'}
          </p>
        ) : (
          <BoardMap
            matchId={matchId}
            hash={boardHash}
            wireToken={wireToken}
            draw={draw}
          />
        )}
      </Disclosure>
    );
  if (!terrain && !mission) return null;
  return (
    <Disclosure title="Map" frame="box" className="max-w-xl">
      {draw()}
    </Disclosure>
  );
}
