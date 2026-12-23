/**
 * A body with the game's own guns on it, for one visible detail level. The
 * body loads once. Every change of the loadout draws on the loaded one.
 */
import { useEffect, useMemo, useState } from 'react';

import { logger } from '@/utils/logger';

import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { MiniatureLevel } from './format';
import type { IMountBodyFiles } from './pack';
import type { useSelectedModel } from './useSelectedModel';

import { assembleCustomMount } from './assembleCustomMount';
import { loadLiveBody, type ILiveBody } from './liveBody';

interface IResult {
  readonly body: IMountBodyFiles;
  readonly attempt: number;
  readonly live?: ILiveBody;
}

/** Without a loadout, which may still be loading, nothing is drawn yet. */
export function useLiveModel(
  body: IMountBodyFiles | undefined,
  level: MiniatureLevel,
  loadout: readonly IMiniatureMount[] | undefined,
  tonnage: number,
): ReturnType<typeof useSelectedModel> {
  const [result, setResult] = useState<IResult>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!body) return;
    const request = new AbortController();
    const finish = (live?: ILiveBody) => {
      if (!request.signal.aborted) setResult({ body, attempt, live });
    };
    void loadLiveBody(body, level, request.signal).then(
      finish,
      (error: unknown) => {
        if (request.signal.aborted) return;
        logger.warn('Unable to load ' + level + ' body ' + body.id, error);
        finish();
      },
    );
    return () => request.abort();
  }, [body, level, attempt]);
  const current =
    body && result?.body === body && result.attempt === attempt
      ? result
      : undefined;
  const live = current?.live;
  const parts = useMemo(
    () =>
      body && live?.surfaces.length && loadout
        ? assembleCustomMount({
            assetId: body.id,
            level,
            bodySurfaces: live.surfaces,
            table: live.table,
            loadout,
            tonnage,
          }).parts
        : undefined,
    [body, live, level, loadout, tonnage],
  );
  return {
    parts,
    loading: !!body && (!current || (!!live && !loadout)),
    failed: !!current && !live?.surfaces.length,
    retry: (): void => setAttempt((n) => n + 1),
  };
}
