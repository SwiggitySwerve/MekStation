/**
 * @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import React, { useMemo, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { GameSide } from '@/types/gameplay';

import type { IWorkshopItem } from './catalog';
import type {
  IMiniatureLoadout,
  IMiniatureMount,
  VoxelDetail,
} from './loadout/types';

import { AppearanceSelect } from '../miniatureAssets/AppearanceSelect';
import { stockModel } from '../miniatureAssets/catalog';
import { liveStockBody } from '../miniatureAssets/liveBody';
import { ModelSource } from '../miniatureAssets/ModelSource';
import { useEffectiveMiniatureChoices } from '../miniatureAssets/preferences';
import { useLiveModel } from '../miniatureAssets/useLiveModel';
import { useSelectedModel } from '../miniatureAssets/useSelectedModel';
import { MechPosture } from '../tabletop/mechMesh';
import { useMiniatureCanvas } from '../tabletop/miniatureRendering/miniatureImage';
import { ComparisonStage } from './ComparisonStage';
import { mountStyle } from './loadout/mountStyle';
import {
  DEFAULT_MINIATURE_DETAIL,
  DEFAULT_MINIATURE_ANGLE,
  normalizeMiniatureAngle,
} from './loadout/view';
import { MapSizeSample } from './MapSizeSample';
import { Sculpt } from './Sculpt';
import { StockControls } from './StockControls';
import {
  loadStockMounts,
  useStockMounts,
  type StockLoader,
} from './stockLoadout';
import { workshopVariants } from './stockVariants';

const utility =
  'border-tactical-border text-tactical-text-secondary hover:bg-tactical-surface-raised focus-visible:ring-tactical-primary flex min-h-11 items-center justify-center gap-1.5 rounded-lg border px-3 text-sm font-medium focus-visible:ring-2 aria-pressed:bg-tactical-primary/10 aria-pressed:text-tactical-primary';

const NO_MOUNTS: readonly IMiniatureMount[] = [];
function SilhouetteGlyph(): React.ReactElement {
  return (
    <svg viewBox="0 0 16 16" className="size-4" aria-hidden="true">
      <circle
        cx="8"
        cy="8"
        r="6.25"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
      />
      <path d="M8 1.75a6.25 6.25 0 0 1 0 12.5Z" fill="currentColor" />
    </svg>
  );
}

export function ModelComparison({
  item,
  variantId: chosen,
  onVariant,
  preview,
  loadStock = loadStockMounts,
}: {
  readonly item: IWorkshopItem;
  /** Exact catalog id of the selected stock design; defaults to the representative. */
  readonly variantId?: string;
  readonly onVariant?: (id: string) => void;
  /** An appearance to show instead of the battle one, never stored. It ends
   * when the player changes the Battle miniature choice. */
  readonly preview?: string;
  readonly loadStock?: StockLoader;
}): React.ReactElement {
  const variants = useMemo(() => workshopVariants(item), [item]);
  const [ownVariant, setOwnVariant] = useState(item.id);
  const wanted = chosen ?? ownVariant;
  const variant =
    variants.find((v) => v.id === wanted) ??
    variants.find((v) => v.id === item.id) ??
    variants[0];
  const { state: stock, retry } = useStockMounts(variant.id, loadStock);
  const [detail, setDetail] = useState<VoxelDetail>(DEFAULT_MINIATURE_DETAIL);
  const [showInternals, setShowInternals] = useState(false);
  const [picked, setPicked] = useState<{
    unitId: string;
    instanceId: string;
  }>();
  const mounts = stock.status === 'ready' ? stock.mounts : NO_MOUNTS;
  const selectedInstanceId =
    picked?.unitId === variant.id &&
    mounts.some((m) => m.instanceId === picked.instanceId)
      ? picked.instanceId
      : undefined;
  // A pending or failed load shows the bare body, never another design's parts.
  const loadout = useMemo<IMiniatureLoadout>(
    () => ({
      equipment: mounts,
      detail,
      showInternals,
      ...(selectedInstanceId ? { selectedInstanceId } : {}),
    }),
    [mounts, detail, showInternals, selectedInstanceId],
  );
  const select = (mount: IMiniatureMount | undefined) => {
    setPicked(mount && { unitId: variant.id, instanceId: mount.instanceId });
    if (mount && mountStyle(mount).internal) setShowInternals(true);
  };
  const [angle, setAngle] = useState(DEFAULT_MINIATURE_ANGLE);
  const [posture, setPosture] = useState(MechPosture.Standing);
  const [tabletop, setTabletop] = useState(false);
  const [previewing, setPreviewing] = useState(preview);
  const shown = useEffectiveMiniatureChoices().get(variant.id);
  const choice = previewing ?? shown;
  const asset = stockModel(
    variant.id,
    choice,
    item.tonnage,
    item.model.referenceId,
  );
  const active = useMiniatureCanvas() ? asset : undefined;
  const [comparison, setCompare] = useState<'map' | 'original' | 'off'>();
  const inspecting = showInternals || !!selectedInstanceId;
  const base =
    active?.mountTrial && !inspecting
      ? stockModel(
          variant.id,
          active.mountTrial.baseId,
          item.tonnage,
          item.model.referenceId,
        )
      : undefined;
  const compareOriginal = comparison === 'original' && !!base;
  const compareMap =
    comparison === 'map' || (comparison === undefined && !active);
  const compare = compareMap || compareOriginal;
  const [side, setSide] = useState(GameSide.Player);
  const [silhouette, setSilhouette] = useState(false);
  // A stock version without its own print is drawn as in battle: its guns on
  // the bare body. Without its record there is only the print.
  const live =
    active && stock.status !== 'error'
      ? liveStockBody(variant.id, choice, item.tonnage, item.model.referenceId)
      : undefined;
  const equipment = stock.status === 'ready' ? mounts : undefined;
  const liveStudio = useLiveModel(live, 'studio', equipment, item.tonnage);
  const printStudio = useSelectedModel(live ? undefined : active, 'studio');
  const studio = live ? liveStudio : printStudio;
  const original = useSelectedModel(
    compareOriginal ? base : undefined,
    'studio',
  );
  const onMap = compareMap || silhouette;
  const liveBoard = useLiveModel(
    onMap ? live : undefined,
    'board',
    equipment,
    item.tonnage,
  );
  const printBoard = useSelectedModel(
    onMap && !live ? active : undefined,
    'board',
  );
  const board = live ? liveBoard : printBoard;
  const fixed = studio.parts;
  const rotate = (value: number) => setAngle(normalizeMiniatureAngle(value));
  const dims = { item, angle, posture, tabletop, side, silhouette };
  const candidate = {
    id: 'candidate',
    label: fixed
      ? compareOriginal && active
        ? active.name
        : 'Studio'
      : 'No 3D model',
    model: fixed ? (
      <Sculpt {...dims} loadout={loadout} fixed={fixed} />
    ) : (
      <div
        role="status"
        className="text-tactical-text-secondary flex size-full items-center justify-center p-4 text-center text-xs"
      >
        {active ? 'Loading 3D model…' : 'No 3D artist model for this chassis'}
      </div>
    ),
  };
  const reference = compareOriginal
    ? {
        id: 'original',
        label: 'Artist original',
        // Use the same studio camera and detail as the candidate. Never
        // substitute a generated body in a panel labelled as the original.
        model: original.parts && (
          <Sculpt {...dims} loadout={loadout} fixed={original.parts} />
        ),
      }
    : {
        id: 'map',
        label: 'Battle map',
        model: board.parts ? (
          <Sculpt {...dims} current fixed={board.parts} tabletop />
        ) : (
          <div
            role="status"
            className="text-tactical-text-secondary flex size-full items-center justify-center p-4 text-center text-xs"
          >
            Tactical base marker on map
          </div>
        ),
      };
  return (
    <section
      aria-label="Model comparison"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && silhouette) {
          event.stopPropagation();
          setSilhouette(false);
        }
      }}
      className="bg-tactical-surface border-tactical-border min-w-0 overflow-hidden rounded-2xl border"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 sm:px-5 sm:py-4">
        <div>
          <h2 className="text-tactical-text-strong text-xl font-semibold tracking-tight sm:text-2xl">
            {item.chassis}
          </h2>
          <div className="text-tactical-text-secondary text-sm">
            {variant.name} · {item.tonnage} t · {item.configuration}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {base && (
            <button
              type="button"
              aria-pressed={compareOriginal}
              onClick={() => setCompare(compareOriginal ? 'off' : 'original')}
              className={utility}
            >
              Compare original
            </button>
          )}
          <button
            type="button"
            aria-pressed={compareMap}
            onClick={() => setCompare(compareMap ? 'off' : 'map')}
            className={utility}
          >
            Compare current map
          </button>
        </div>
      </div>
      <ComparisonStage
        angle={angle}
        rotate={rotate}
        reference={compare ? reference : undefined}
        candidate={candidate}
      >
        {silhouette && (
          <MapSizeSample
            item={item}
            angle={angle}
            posture={posture}
            side={side}
            loadout={loadout}
            fixed={board.parts}
          />
        )}
      </ComparisonStage>
      <div className="space-y-2 p-3 sm:p-4">
        <div className="flex items-center gap-2">
          <button
            type="button"
            className={utility}
            aria-label="Rotate left"
            onClick={() => rotate(angle - 60)}
          >
            <AppIcon name="chevron-left" />
          </button>
          <input
            type="range"
            className="accent-tactical-primary h-11 min-w-0 flex-1 cursor-pointer"
            aria-label="Rotate models"
            min={0}
            max={359}
            value={angle}
            onChange={(e) => setAngle(e.currentTarget.valueAsNumber)}
          />
          <output className="text-tactical-text-secondary w-10 text-center text-sm tabular-nums">
            {angle}°
          </output>
          <button
            type="button"
            className={utility}
            aria-label="Rotate right"
            onClick={() => rotate(angle + 60)}
          >
            <AppIcon name="chevron-right" />
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          <select
            className={
              utility + ' bg-tactical-surface min-w-32 pr-7 capitalize'
            }
            aria-label="Pose"
            value={posture}
            onChange={(e) => {
              const selected = Object.values(MechPosture).find(
                (p) => p === e.currentTarget.value,
              );
              if (selected) setPosture(selected);
            }}
          >
            {Object.values(MechPosture).map((p) => (
              <option key={p} value={p}>
                {p.charAt(0).toUpperCase() + p.slice(1)}
              </option>
            ))}
          </select>
          <button
            type="button"
            className={utility}
            aria-pressed={tabletop}
            onClick={() => setTabletop(!tabletop)}
          >
            Map angle
          </button>
          <button
            type="button"
            className={utility}
            aria-pressed={side === GameSide.Opponent}
            onClick={() =>
              setSide(
                side === GameSide.Player ? GameSide.Opponent : GameSide.Player,
              )
            }
          >
            Opposing colors
          </button>
          <button
            type="button"
            className={utility}
            aria-pressed={silhouette}
            title="Flat shapes without paint, with a map-size sample. Esc exits."
            onClick={() => setSilhouette(!silhouette)}
          >
            <SilhouetteGlyph />
            Silhouette
          </button>
          <button
            type="button"
            className={utility}
            onClick={() => {
              setAngle(DEFAULT_MINIATURE_ANGLE);
              setPosture(MechPosture.Standing);
              setTabletop(false);
              setCompare(undefined);
              setSide(GameSide.Player);
              setSilhouette(false);
              setDetail(DEFAULT_MINIATURE_DETAIL);
              setShowInternals(false);
              setPicked(undefined);
            }}
          >
            Reset view
          </button>
        </div>
        <AppearanceSelect
          designId={variant.id}
          onChange={() => {
            setPreviewing(undefined);
            setPicked(undefined);
            setShowInternals(false);
          }}
        />
        {asset && <ModelSource asset={asset} designId={variant.id} />}
        {(studio.loading || board.loading || original.loading) && (
          <p role="status" className="text-tactical-text-secondary text-xs">
            Loading 3D model…
          </p>
        )}
        {(studio.failed || board.failed || original.failed) && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-2 text-sm"
          >
            <span>
              {original.failed
                ? 'Original model unavailable.'
                : '3D model unavailable.'}
            </span>
            <button
              type="button"
              className={utility}
              onClick={() => {
                if (studio.failed) studio.retry();
                if (board.failed) board.retry();
                if (original.failed) original.retry();
              }}
            >
              Retry model
            </button>
          </div>
        )}
        <StockControls
          fixed={!!fixed}
          variants={variants}
          variantId={variant.id}
          onVariant={(id) => {
            setOwnVariant(id);
            onVariant?.(id);
          }}
          state={stock}
          retry={retry}
          detail={detail}
          onDetail={setDetail}
          showInternals={showInternals}
          onInternals={setShowInternals}
          selectedInstanceId={selectedInstanceId}
          onSelect={select}
        />
        <p className="text-tactical-text-secondary text-xs leading-relaxed">
          Drag to rotate. Each miniature is an artist’s interpretation.
          Appearance never changes equipment in the stock record. Not official
          art or exact proportions.
        </p>
      </div>
    </section>
  );
}
