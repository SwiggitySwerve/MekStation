/**
 * A body with the game's own guns on it, for one visible detail level. The
 * body loads once. Every change of the loadout draws on the loaded one. A
 * body which cannot be loaded leaves what shows without it: the print.
 */
import { useEffect, useMemo, useState } from 'react';

import { logger } from '@/utils/logger';

import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { MiniatureLevel } from './format';
import type { IMiniatureAsset, IMountBodyFiles } from './pack';

import { assembleCustomMount } from './assembleCustomMount';
import { loadLiveBody, type ILiveBody } from './liveBody';
import { useSelectedModel } from './useSelectedModel';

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

/** The body with these guns, or the print where there is no body or its file
 * cannot be loaded. A retry asks for both again. */
export function useBodyOrPrint(
  body: IMountBodyFiles | undefined,
  print: IMiniatureAsset | undefined,
  level: MiniatureLevel,
  loadout: readonly IMiniatureMount[] | undefined,
  tonnage: number,
): ReturnType<typeof useSelectedModel> {
  const live = useLiveModel(body, level, loadout, tonnage);
  const printed = useSelectedModel(
    !body || live.failed ? print : undefined,
    level,
  );
  if (!body) return printed;
  if (!live.failed) return live;
  return {
    ...printed,
    retry: (): void => {
      live.retry();
      printed.retry();
    },
  };
}
