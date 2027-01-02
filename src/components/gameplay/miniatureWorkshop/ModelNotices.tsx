/** Loading and recovery belong to the same model in both sizes.
 * @spec src/components/gameplay/miniatureWorkshop/RULES.md
 */
import React from 'react';

import { Button } from '@/components/ui';

import type { useSelectedModel } from '../miniatureAssets/useSelectedModel';
import type {
  useFittedModel,
  useWeaponFit,
} from '../miniatureSwaps/useFittedModel';
import type { StockLoadState } from './stockLoadout';

export function StockNotice({
  state,
  retry,
}: {
  readonly state: StockLoadState;
  readonly retry: () => void;
}): React.ReactElement | null {
  if (state.status === 'ready') return null;
  if (state.status === 'loading')
    return (
      <p role="status" className="text-tactical-text-secondary text-sm">
        Loading stock equipment…
      </p>
    );
  return (
    <div
      role="alert"
      className="text-text-theme-primary border-warning flex flex-wrap items-center gap-2 border-l-2 pl-3 text-sm"
    >
      <span className="min-w-0 flex-1">
        Stock equipment could not be loaded. Stock weapons cannot be verified.
      </span>
      <Button type="button" onClick={retry}>
        Retry
      </Button>
    </div>
  );
}

export function ModelNotice({
  studio,
  board,
  original,
  fit,
}: {
  readonly studio: ReturnType<typeof useFittedModel>;
  readonly board?: ReturnType<typeof useFittedModel>;
  readonly original: ReturnType<typeof useSelectedModel>;
  readonly fit: ReturnType<typeof useWeaponFit>;
}): React.ReactElement | null {
  const visible = board ? [studio, board] : [studio];
  const models = [...visible, original];
  const broken = models.filter((model) => model.failed);
  const unarmed =
    fit === null || fit?.weapons.length
      ? visible.filter((model) => !model.armed)
      : [];
  if (!broken.length && unarmed.some((model) => model.loading && model.parts)) {
    return (
      <p role="status" className="text-tactical-text-secondary text-sm">
        Loading weapon models…
      </p>
    );
  }
  if (!broken.length && !unarmed.length) {
    return studio.parts && models.some((model) => model.loading) ? (
      <p role="status" className="text-tactical-text-secondary text-xs">
        Loading 3D model…
      </p>
    ) : null;
  }
  const message = original.failed
    ? 'Original model unavailable.'
    : broken.length
      ? '3D model unavailable.'
      : 'Weapon models unavailable. The body is shown without them.';
  return (
    <div role="alert" className="flex flex-wrap items-center gap-2 text-sm">
      <span>{message}</span>
      <Button
        type="button"
        onClick={() => {
          for (const model of new Set([...broken, ...unarmed])) model.retry();
        }}
      >
        {broken.length ? 'Retry Model' : 'Retry Weapons'}
      </Button>
    </div>
  );
}
