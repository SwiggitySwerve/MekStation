/**
 * One subscription per visible detail level. Reject superseded results even
 * when the old fetch finished between rendering and the cleanup effect.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { useEffect, useState } from 'react';

import { logger } from '@/utils/logger';

import type { MiniatureLevel } from './format';
import type { IMiniatureAsset } from './pack';

import { loadModel } from './load';

interface IResult {
  readonly asset: IMiniatureAsset;
  readonly attempt: number;
  readonly parts: Awaited<ReturnType<typeof loadModel>>;
}

interface ISelectedModel {
  readonly parts: IResult['parts'];
  readonly loading: boolean;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useSelectedModel(
  asset: IMiniatureAsset | undefined,
  level: MiniatureLevel,
): ISelectedModel {
  const [result, setResult] = useState<IResult>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!asset) return;
    const request = new AbortController();
    const finish = (parts: IResult['parts']) => {
      if (!request.signal.aborted) setResult({ asset, parts, attempt });
    };
    void loadModel(asset, level, request.signal).then(
      finish,
      (error: unknown) => {
        if (request.signal.aborted) return;
        logger.warn(
          'Unable to load ' + level + ' miniature ' + asset.id,
          error,
        );
        finish(undefined);
      },
    );
    return () => request.abort();
  }, [asset, level, attempt]);
  const current =
    asset && result?.asset === asset && result.attempt === attempt
      ? result
      : undefined;
  return {
    parts: current?.parts,
    loading: !!asset && !current,
    failed: !!current && !current.parts,
    retry: (): void => setAttempt((n) => n + 1),
  };
}
