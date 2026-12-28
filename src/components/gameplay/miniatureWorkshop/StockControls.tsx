/**
 * Stock design, voxel detail and equipment inspection for the workshop model.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import React, { useId } from 'react';

import type { IMiniatureMount, VoxelDetail } from './loadout/types';
import type { StockLoadState } from './stockLoadout';
import type { IWorkshopVariant } from './stockVariants';

import { mountStyle } from './loadout/mountStyle';
import { MINIATURE_DETAILS as VOXEL_DETAILS } from './loadout/view';

const control =
  'border-tactical-border bg-tactical-surface text-tactical-text focus-visible:ring-tactical-primary min-h-11 rounded-control border text-sm focus-visible:ring-2';
const pressed =
  'aria-pressed:border-tactical-primary aria-pressed:bg-tactical-primary/10 aria-pressed:text-tactical-primary';

export function mountPlacement(mount: IMiniatureMount): string {
  const where = mount.location ?? 'Unassigned';
  return mount.isRearMounted ? where + ' · Rear' : where;
}

export function StockControls(props: {
  readonly variants: readonly IWorkshopVariant[];
  readonly variantId: string;
  readonly onVariant: (id: string) => void;
  readonly state: StockLoadState;
  readonly retry: () => void;
  readonly detail: VoxelDetail;
  readonly fixed?: boolean;
  readonly onDetail: (detail: VoxelDetail) => void;
  readonly showInternals: boolean;
  readonly onInternals: (show: boolean) => void;
  readonly selectedInstanceId?: string;
  readonly onSelect: (mount: IMiniatureMount | undefined) => void;
}): React.ReactElement {
  const { variants, variantId, state } = props;
  const detailName = useId();
  const position = variants.findIndex((v) => v.id === variantId) + 1;
  const mounts = state.status === 'ready' ? state.mounts : [];
  const internal = mounts.filter((m) => mountStyle(m).internal).length;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex min-w-0 flex-[1_1_11rem] flex-col gap-1">
          <span className="text-tactical-text-secondary text-xs tabular-nums">
            Stock design · {position} of {variants.length}
          </span>
          <select
            aria-label="Stock variant"
            className={control + ' w-full min-w-0 px-2'}
            value={variantId}
            disabled={variants.length < 2}
            onChange={(e) => props.onVariant(e.currentTarget.value)}
          >
            {variants.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
        {!props.fixed && (
          <div
            role="radiogroup"
            aria-label="Voxel detail"
            className="border-tactical-border rounded-control flex shrink-0 border p-0.5"
          >
            {VOXEL_DETAILS.map((value) => (
              <label
                key={value}
                className="relative size-11"
                title={
                  value === 1
                    ? 'Original blocks'
                    : 'Fine details at 1/' + value + ' of the original step'
                }
              >
                <input
                  type="radio"
                  name={detailName}
                  value={value}
                  checked={props.detail === value}
                  aria-label={value + '× voxel detail'}
                  className="peer absolute inset-0 size-full cursor-pointer opacity-0"
                  onChange={() => props.onDetail(value)}
                />
                <span className="text-tactical-text-secondary peer-checked:bg-tactical-primary/15 peer-checked:text-tactical-primary peer-focus-visible:ring-tactical-primary rounded-control pointer-events-none grid size-full place-items-center text-sm font-semibold tabular-nums peer-focus-visible:ring-2">
                  {value}×
                </span>
              </label>
            ))}
          </div>
        )}
        <button
          type="button"
          aria-pressed={props.showInternals}
          className={control + ' ' + pressed + ' shrink-0 px-3 font-normal'}
          onClick={() => props.onInternals(!props.showInternals)}
        >
          Internals
        </button>
      </div>
      {state.status === 'loading' && (
        <p role="status" className="text-tactical-text-secondary text-xs">
          Loading stock equipment…
          {!props.fixed && ' The bare body is shown until it arrives.'}
        </p>
      )}
      {state.status === 'error' && (
        <div
          role="alert"
          className="text-tactical-text-secondary flex flex-wrap items-center gap-2 text-xs"
        >
          <span className="min-w-0 flex-1">
            Stock equipment could not be loaded.
            {!props.fixed && ' The model shows the bare body.'}
          </span>
          <button
            type="button"
            className={control + ' px-3 font-normal'}
            onClick={props.retry}
          >
            Retry
          </button>
        </div>
      )}
      {state.status === 'ready' && (
        <details className="text-xs">
          <summary className="text-tactical-text min-h-11 cursor-pointer py-3 text-sm">
            {mounts.length} stock {mounts.length === 1 ? 'item' : 'items'}
            {internal ? ' · ' + internal + ' internal' : ''}
          </summary>
          {mounts.length ? (
            <ul
              aria-label="Stock equipment"
              className="grid gap-1 sm:grid-cols-2"
            >
              {mounts.map((mount) => {
                const inside = mountStyle(mount).internal;
                const active = mount.instanceId === props.selectedInstanceId;
                return (
                  <li key={mount.instanceId} className="min-w-0">
                    <button
                      type="button"
                      aria-pressed={active}
                      data-instance-id={mount.instanceId}
                      className={
                        control +
                        ' ' +
                        pressed +
                        ' flex min-h-8 w-full min-w-0 items-center gap-2 px-3 py-1 text-left'
                      }
                      onClick={() => props.onSelect(active ? undefined : mount)}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block font-normal break-words">
                          {mount.name}
                        </span>
                        <span className="text-tactical-text-secondary block">
                          {mountPlacement(mount)}
                        </span>
                      </span>
                      {inside && (
                        <span className="text-tactical-text-secondary border-tactical-border rounded-tag shrink-0 border px-2 py-0.5 text-xs">
                          Internal
                        </span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-tactical-text-secondary pb-2">
              No equipment in the stock record.
              {!props.fixed && ' The model shows the bare body.'}
            </p>
          )}
        </details>
      )}
    </div>
  );
}
