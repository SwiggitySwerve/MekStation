/** @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md */
import { useCallback, useEffect, useState } from 'react';

import type { IGameEvent } from '@/types/gameplay';

import { loadReplayEvents } from './loadReplayEvents';

interface IRecording {
  readonly events: readonly IGameEvent[];
  readonly name: string;
  readonly source: 'demo' | 'match' | 'upload';
}

type LoadState =
  | { readonly status: 'loading' | 'retrying' | 'cleared' }
  | { readonly status: 'failed'; readonly message: string }
  | { readonly status: 'loaded'; readonly recording: IRecording };

interface IGameReplaySource {
  readonly recording: IRecording | null;
  readonly loading: boolean;
  readonly retrying: boolean;
  readonly error: string | null;
  readonly retry: () => void;
  readonly openFile: (events: readonly IGameEvent[], name: string) => void;
  readonly clear: () => void;
}

/** A local file takes precedence, even if a previous retry completes later.
 * The route keys this state by game so an upload never follows navigation. */
export function useGameReplaySource(gameId: string): IGameReplaySource {
  const [load, setLoad] = useState<LoadState>({ status: 'loading' });
  const [upload, setUpload] = useState<IRecording | null>(null);
  const pending = load.status === 'loading' || load.status === 'retrying';

  useEffect(() => {
    if (!pending) return;
    let cancelled = false;
    void loadReplayEvents(gameId).then(
      (events) => {
        if (cancelled) return;
        if (!events) {
          setLoad({
            status: 'failed',
            message:
              'Replay not found for this game. Retry or load a .jsonl file.',
          });
          return;
        }
        setLoad({
          status: 'loaded',
          recording:
            gameId === 'demo'
              ? { events, source: 'demo', name: 'Demo battle' }
              : { events, source: 'match', name: `match-log:${gameId}` },
        });
      },
      () => {
        if (!cancelled)
          setLoad({
            status: 'failed',
            message: 'Could not load the replay. Retry or load a .jsonl file.',
          });
      },
    );
    return () => {
      cancelled = true;
    };
  }, [gameId, pending]);

  const retry = useCallback(() => {
    setLoad((current) =>
      current.status === 'failed' ? { status: 'retrying' } : current,
    );
  }, []);
  const openFile = useCallback(
    (events: readonly IGameEvent[], name: string) => {
      setUpload({ events, name, source: 'upload' });
    },
    [],
  );
  const clear = useCallback(() => {
    if (upload) setUpload(null);
    else setLoad({ status: 'cleared' });
  }, [upload]);

  return {
    recording: upload ?? (load.status === 'loaded' ? load.recording : null),
    loading: load.status === 'loading',
    retrying: load.status === 'retrying',
    error: load.status === 'failed' ? load.message : null,
    retry,
    openFile,
    clear,
  };
}
