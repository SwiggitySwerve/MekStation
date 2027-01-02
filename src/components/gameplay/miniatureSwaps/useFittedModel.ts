/**
 * The body with its weapons, for one visible detail level. The model on show
 * stays until a changed weapon is there. A body or weapon which cannot be
 * loaded leaves what the design shows without them.
 * @spec docs/miniature-weapon-mounts.md
 */
import { useEffect, useMemo, useState } from 'react';

import { logger } from '@/utils/logger';

import type { MiniatureLevel } from '../miniatureAssets/format';
import type { IMiniatureAsset, IMountBodyFiles } from '../miniatureAssets/pack';
import type { useSelectedModel } from '../miniatureAssets/useSelectedModel';
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';
import type { IFittedBody } from './fittedBody';
import type { IWeaponFit, ShapeChoices } from './fitWeapons';

import { forgetMissingWeapons } from '../miniatureAssets/load';
import { useBodyOrPrint } from '../miniatureAssets/useLiveModel';
import { assembleFitted } from './assembleFitted';
import { retryFitter, useFitter } from './fitter';
import { loadFitted } from './loadFitted';

type Shown = ReturnType<typeof useSelectedModel>;

/** Nothing without a body, or while its loadout or the points still load. Null
 * when the points cannot be loaded. */
export function useWeaponFit(
  body: IFittedBody | undefined,
  loadout: readonly IMiniatureMount[] | undefined,
  tonnage: number,
  choices?: ShapeChoices,
): IWeaponFit | null | undefined {
  const fitBody = useFitter(body?.asset.id);
  return useMemo(() => {
    if (!body) return undefined;
    if (!fitBody) return fitBody;
    return loadout && fitBody(loadout, tonnage, choices);
  }, [body, fitBody, loadout, tonnage, choices]);
}

interface IPlan {
  /** Of all which decides what is drawn. */
  readonly key: string;
  readonly asset: IMiniatureAsset;
  readonly fit: IWeaponFit;
}

/** The same plan for as long as the same model is wanted: most edits of a
 * loadout touch no weapon. */
function usePlan(
  body: IFittedBody | undefined,
  fit: IWeaponFit | null | undefined,
  level: MiniatureLevel,
) {
  const subject = body && [body.designId, body.asset.id, level].join();
  const next = useMemo((): IPlan | undefined => {
    if (!body || !fit || !subject) return;
    const weapons = fit.weapons.map((w) => [w.seat.id, w.shape.id, w.frame]);
    const key = JSON.stringify([subject, weapons]);
    return { key, asset: body.asset, fit };
  }, [body, fit, subject]);
  const [held, setHeld] = useState(next);
  if (held?.key !== next?.key) setHeld(next);
  return { subject, plan: held?.key === next?.key ? held : next };
}

interface IResult {
  /** The design, body and detail level are known even if points failed. */
  readonly subject: string;
  readonly plan?: IPlan;
  readonly attempt: number;
  readonly parts?: Shown['parts'];
}

/** `armed` is false when the model shows no weapons of ours: without a
 * fitted body, and after a file failed. */
export function useFittedModel(
  body: IFittedBody | undefined,
  fit: IWeaponFit | null | undefined,
  /** What shows without the weapons. */
  otherwise: {
    readonly body: IMountBodyFiles | undefined;
    readonly print: IMiniatureAsset | undefined;
  },
  level: MiniatureLevel,
  loadout: readonly IMiniatureMount[] | undefined,
  tonnage: number,
): Shown & {
  readonly armed: boolean;
  /** Only when the visible assembly represents this exact request. */
  readonly drawnFit?: IWeaponFit;
} {
  const { subject, plan } = usePlan(body, fit, level);
  const [result, setResult] = useState<IResult>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!plan || !subject) return;
    const request = new AbortController();
    const finish = (parts?: Shown['parts']) => {
      if (!request.signal.aborted) setResult({ subject, plan, attempt, parts });
    };
    void loadFitted(plan.asset, plan.fit, level, request.signal)
      .then(
        (loaded) =>
          loaded &&
          assembleFitted({ assetId: plan.asset.id, fit: plan.fit, ...loaded }),
      )
      .then(finish, (error: unknown) => {
        if (request.signal.aborted) return;
        logger.warn(
          'Unable to load the ' +
            level +
            ' weapons of ' +
            plan.asset.id +
            '. Showing it without them.',
          error,
        );
        finish();
      });
    return () => request.abort();
  }, [plan, subject, level, attempt]);

  const last = subject && result?.subject === subject ? result : undefined;
  const loading = !plan || last?.plan !== plan || last.attempt !== attempt;
  const armed = !!body && fit !== null && !(last && !last.parts);
  const other = useBodyOrPrint(
    armed ? undefined : otherwise.body,
    armed ? undefined : otherwise.print,
    level,
    loadout,
    tonnage,
  );
  if (armed) {
    return {
      armed,
      parts: last?.parts,
      loading,
      // A plan may reuse identical triangles for a different instance or
      // different omitted companions. The current fit owns their identities.
      drawnFit: !loading && last?.parts?.length && fit ? fit : undefined,
      failed: false,
      retry: (): void => setAttempt((n) => n + 1),
    };
  }
  return {
    ...other,
    armed,
    loading: other.loading || (!!body && fit !== null && loading),
    retry: (): void => {
      forgetMissingWeapons();
      // A failed point import has no plan. Remember its subject so the
      // print stays on show until that subject's fitted parts arrive.
      if (fit === null && subject) setResult({ subject, attempt });
      if (body) retryFitter(body.asset.id);
      setAttempt((n) => n + 1);
      // Keep a good print visible while its weapons are retried.
      if (other.failed) other.retry();
    },
  };
}
