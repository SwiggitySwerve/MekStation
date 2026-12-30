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

import { forgetMissingWeapons } from '../miniatureAssets/load';
import { useBodyOrPrint } from '../miniatureAssets/useLiveModel';
import { assembleFitted } from './assembleFitted';
import { fitWeapons, type IWeaponFit, type ShapeChoices } from './fitWeapons';
import { loadFitted } from './loadFitted';

type Shown = ReturnType<typeof useSelectedModel>;

/** Nothing without a body, or while its loadout is still loading. */
export function useWeaponFit(
  body: IFittedBody | undefined,
  loadout: readonly IMiniatureMount[] | undefined,
  tonnage: number,
  choices?: ShapeChoices,
): IWeaponFit | undefined {
  return useMemo(
    () => body && loadout && fitWeapons(body.seats, loadout, tonnage, choices),
    [body, loadout, tonnage, choices],
  );
}

interface IPlan {
  /** Of the design, the body and the detail level. */
  readonly subject: string;
  /** Of all which decides what is drawn. */
  readonly key: string;
  readonly asset: IMiniatureAsset;
  readonly fit: IWeaponFit;
}

/** The same plan for as long as the same model is wanted: most edits of a
 * loadout touch no weapon. */
function usePlan(
  body: IFittedBody | undefined,
  fit: IWeaponFit | undefined,
  level: MiniatureLevel,
) {
  const subject = body && [body.designId, body.asset.id, level].join();
  const next = useMemo((): IPlan | undefined => {
    if (!body || !fit || !subject) return;
    const weapons = fit.weapons.map((w) => [w.seat.id, w.shape.id, w.frame]);
    const key = JSON.stringify([subject, weapons]);
    return { subject, key, asset: body.asset, fit };
  }, [body, fit, subject]);
  const [held, setHeld] = useState(next);
  if (held?.key !== next?.key) setHeld(next);
  return { subject, plan: held?.key === next?.key ? held : next };
}

interface IResult {
  readonly plan: IPlan;
  readonly attempt: number;
  readonly parts?: Shown['parts'];
}

/** `armed` is false when the model shows no weapons of ours: without a
 * fitted body, and after a file failed. */
export function useFittedModel(
  body: IFittedBody | undefined,
  fit: IWeaponFit | undefined,
  /** What shows without the weapons. */
  otherwise: {
    readonly body: IMountBodyFiles | undefined;
    readonly print: IMiniatureAsset | undefined;
  },
  level: MiniatureLevel,
  loadout: readonly IMiniatureMount[] | undefined,
  tonnage: number,
): Shown & { readonly armed: boolean } {
  const { subject, plan } = usePlan(body, fit, level);
  const [result, setResult] = useState<IResult>();
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!plan) return;
    const request = new AbortController();
    const finish = (parts?: Shown['parts']) => {
      if (!request.signal.aborted) setResult({ plan, attempt, parts });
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
  }, [plan, level, attempt]);

  const last = subject && result?.plan.subject === subject ? result : undefined;
  const armed = !!body && !(last && !last.parts);
  const other = useBodyOrPrint(
    armed ? undefined : otherwise.body,
    armed ? undefined : otherwise.print,
    level,
    loadout,
    tonnage,
  );
  if (armed)
    return {
      armed,
      parts: last?.parts,
      loading: last?.plan !== plan || last?.attempt !== attempt || !plan,
      failed: false,
      retry: (): void => setAttempt((n) => n + 1),
    };
  return {
    ...other,
    armed,
    retry: (): void => {
      forgetMissingWeapons();
      setAttempt((n) => n + 1);
      other.retry();
    },
  };
}
