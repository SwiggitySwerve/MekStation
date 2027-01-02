/**
 * Stock design, voxel detail and equipment inspection for the workshop model.
 */
import React, { useId } from 'react';

import {
  Button,
  Disclosure,
  IconButton,
  pressedTint,
  Select,
} from '@/components/ui';
import { CONTROL_HEIGHT, CONTROL_SQUARE } from '@/components/ui/controlSize';

import type { IMiniatureMount, VoxelDetail } from './loadout/types';
import type { StockLoadState } from './stockLoadout';
import type { IWorkshopVariant } from './stockVariants';

import { InternalEquipment } from './EquipmentInspection';
import { mountStyle } from './loadout/mountStyle';
import {
  MINIATURE_DETAILS as VOXEL_DETAILS,
  mountPlacement,
} from './loadout/view';
import { stockDesignName } from './stockVariants';

const control =
  CONTROL_HEIGHT +
  ' border-tactical-border bg-tactical-surface text-tactical-text focus-visible:ring-tactical-primary rounded-control border text-sm focus-visible:ring-2';
const pressed =
  'aria-pressed:border-tactical-primary aria-pressed:bg-tactical-primary/10 aria-pressed:text-tactical-primary';

export { mountPlacement } from './loadout/view';

export function StockControls(props: {
  readonly chassis: string;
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
  const designId = useId();
  const position = variants.findIndex((v) => v.id === variantId) + 1;
  const step = (direction: -1 | 1) => {
    const index =
      (position - 1 + direction + variants.length) % variants.length;
    props.onVariant(variants[index].id);
  };
  const mounts = state.status === 'ready' ? state.mounts : [];
  const internal = mounts.filter((m) => mountStyle(m).internal).length;
  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label
            htmlFor={designId}
            className="text-text-theme-primary flex flex-wrap items-baseline gap-x-2 text-sm font-semibold"
          >
            Stock Design
            <span className="text-text-theme-secondary font-normal tabular-nums">
              {variants.length === 1
                ? 'Only design'
                : `${position} of ${variants.length}`}
            </span>
          </label>
          <Button
            type="button"
            aria-pressed={props.showInternals}
            className={pressedTint}
            title="Show internal equipment"
            onClick={() => props.onInternals(!props.showInternals)}
          >
            Internals
            <span aria-hidden="true" className="min-w-[2ch] font-semibold">
              {props.showInternals ? 'On' : 'Off'}
            </span>
          </Button>
        </div>
        <div className="flex items-center gap-2">
          {variants.length > 1 && (
            <IconButton
              label="Previous Design"
              icon="chevron-left"
              className="border-edge-press border"
              onClick={() => step(-1)}
            />
          )}
          <div className="min-w-0 flex-1">
            <Select
              id={designId}
              variant="compact"
              aria-label="Stock variant"
              value={variantId}
              disabled={variants.length < 2}
              onChange={(e) => props.onVariant(e.currentTarget.value)}
            >
              {variants.map((v) => (
                <option key={v.id} value={v.id}>
                  {stockDesignName(props.chassis, v.name)}
                </option>
              ))}
            </Select>
          </div>
          {variants.length > 1 && (
            <IconButton
              label="Next Design"
              icon="chevron-right"
              className="border-edge-press border"
              onClick={() => step(1)}
            />
          )}
        </div>
        {!props.fixed && (
          <div
            role="radiogroup"
            aria-label="Voxel detail"
            className="border-tactical-border rounded-control flex w-fit border p-0.5"
          >
            {VOXEL_DETAILS.map((value) => (
              <label
                key={value}
                className={'relative ' + CONTROL_SQUARE}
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
      </div>
      {state.status === 'loading' && (
        <p role="status" className="text-tactical-text-secondary text-sm">
          Loading stock equipment…
        </p>
      )}
      {state.status === 'error' && (
        <div
          role="alert"
          className="text-text-theme-primary border-warning flex flex-wrap items-center gap-2 border-l-2 pl-3 text-sm"
        >
          <span className="min-w-0 flex-1">
            Stock equipment could not be loaded. Stock weapons cannot be
            verified.
          </span>
          <Button type="button" onClick={props.retry}>
            Retry
          </Button>
        </div>
      )}
      {state.status === 'ready' && props.showInternals && (
        <InternalEquipment
          equipment={mounts}
          selected={props.selectedInstanceId}
        />
      )}
      {state.status === 'ready' && (
        <Disclosure
          title={
            <>
              <span className="text-text-theme-primary font-semibold">
                Equipment
              </span>
              <span className="flex-1 text-right">
                {mounts.length} stock {mounts.length === 1 ? 'item' : 'items'}
                {internal ? ' · ' + internal + ' internal' : ''}
              </span>
            </>
          }
        >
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
                        ' flex w-full min-w-0 items-center gap-2 px-3 py-1 text-left'
                      }
                      onClick={() => props.onSelect(active ? undefined : mount)}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold break-words">
                          {mount.name}
                        </span>
                        <span className="text-tactical-text-secondary block">
                          {mountPlacement(mount)}
                        </span>
                      </span>
                      {inside && (
                        <span className="text-tactical-text-secondary shrink-0 text-sm">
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
        </Disclosure>
      )}
    </div>
  );
}
