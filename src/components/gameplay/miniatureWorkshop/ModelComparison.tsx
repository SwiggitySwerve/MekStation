import React, { useMemo, useState } from 'react';

import { Button, IconButton, pressedTint } from '@/components/ui';
import { CONTROL_HEIGHT } from '@/components/ui/controlSize';
import { GameSide } from '@/types/gameplay';

import type { IWorkshopItem } from './catalog';
import type {
  IMiniatureLoadout,
  IMiniatureMount,
  VoxelDetail,
} from './loadout/types';

import { AppearanceSelect } from '../miniatureAssets/AppearanceSelect';
import { stockModel } from '../miniatureAssets/catalog';
import { ForcePaint } from '../miniatureAssets/ForcePaint';
import { liveStockBody } from '../miniatureAssets/liveBody';
import { ModelSource } from '../miniatureAssets/ModelSource';
import {
  useEffectiveMiniatureChoices,
  useMiniaturePaint,
  useWeaponShapes,
} from '../miniatureAssets/preferences';
import { useSelectedModel } from '../miniatureAssets/useSelectedModel';
import { fittedBody } from '../miniatureSwaps/fittedBody';
import { useFittedModel, useWeaponFit } from '../miniatureSwaps/useFittedModel';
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
import { stockDesignName, workshopVariants } from './stockVariants';
import { WeaponShapes } from './WeaponShapes';
import { WorkshopView } from './WorkshopView';

const NO_MOUNTS: readonly IMiniatureMount[] = [];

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
  const numbered = /^\d+$/.test(variant.name);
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
  const rotationLabel = React.useId();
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
  const forcePaint = useMiniaturePaint();
  const paint = side === GameSide.Player ? forcePaint : undefined;
  const [silhouette, setSilhouette] = useState(false);
  // A stock version without its own print is drawn as in battle: its guns on
  // the bare body. Without its record there is only the print.
  const live =
    active && stock.status !== 'error'
      ? liveStockBody(variant.id, choice, item.tonnage, item.model.referenceId)
      : undefined;
  const equipment = stock.status === 'ready' ? mounts : undefined;
  // An unarmed body with connection points carries the weapons in the same way.
  const known = !!active && stock.status !== 'error';
  const { referenceId } = item.model;
  const armory = useMemo(
    () =>
      known
        ? fittedBody(variant.id, choice, item.tonnage, referenceId)
        : undefined,
    [known, variant.id, choice, item.tonnage, referenceId],
  );
  const shapes = useWeaponShapes().get(variant.id);
  const fit = useWeaponFit(armory, equipment, item.tonnage, shapes);
  const studio = useFittedModel(
    armory,
    fit,
    { body: live, print: active },
    'studio',
    equipment,
    item.tonnage,
  );
  const original = useSelectedModel(
    compareOriginal ? base : undefined,
    'studio',
  );
  const onMap = compareMap || silhouette;
  const board = useFittedModel(
    onMap ? armory : undefined,
    fit,
    { body: onMap ? live : undefined, print: onMap ? active : undefined },
    'board',
    equipment,
    item.tonnage,
  );
  // Files which did not load leave a body without the weapons it should have.
  const unarmed =
    fit === null || fit?.weapons.length
      ? [studio, ...(onMap ? [board] : [])].filter((m) => !m.armed)
      : [];
  const models = [studio, board, original];
  const broken = models.filter((m) => m.failed);
  const fixed = studio.parts;
  // Keep a single model in view while editing on a phone. Let a loading or
  // unavailable preview scroll away so the controls and retry stay accessible.
  const pinOnPhone = !!fixed && !compare && !silhouette;
  const rotate = (value: number) => setAngle(normalizeMiniatureAngle(value));
  const dims = { item, angle, posture, tabletop, side, silhouette, paint };
  const candidate = {
    id: 'candidate',
    label: !active
      ? 'No 3D Model'
      : compareOriginal
        ? active.name
        : compare || !fixed
          ? 'Studio'
          : 'Studio · Drag To Rotate',
    model: fixed ? (
      <Sculpt {...dims} loadout={loadout} fixed={fixed} />
    ) : (
      <div
        role="status"
        className="text-tactical-text-secondary flex size-full items-center justify-center p-4 text-center text-xs"
      >
        {!active
          ? 'No 3D artist model for this chassis'
          : studio.loading
            ? 'Loading 3D model…'
            : 'Preview unavailable'}
      </div>
    ),
  };
  const reference = compareOriginal
    ? {
        id: 'original',
        label: 'Artist Original',
        // Use the same studio camera and detail as the candidate. Never
        // substitute a generated body in a panel labelled as the original.
        model: original.parts && (
          <Sculpt {...dims} loadout={loadout} fixed={original.parts} />
        ),
      }
    : {
        id: 'map',
        label: 'Battle Map',
        model: board.parts ? (
          <Sculpt {...dims} current fixed={board.parts} tabletop />
        ) : (
          <div
            role="status"
            className="text-tactical-text-secondary flex size-full items-center justify-center p-4 text-center text-xs"
          >
            Tactical Base Marker On Map
          </div>
        ),
      };
  return (
    <section
      aria-label="Model Comparison"
      onKeyDown={(event) => {
        if (event.key === 'Escape' && silhouette) {
          event.stopPropagation();
          setSilhouette(false);
        }
      }}
      className={
        'bg-tactical-surface border-tactical-border rounded-box min-w-0 overflow-clip border [--studio-height:min(70vw,29dvh)] ' +
        (pinOnPhone
          ? 'max-sm:[&_:focus-visible]:scroll-mt-[calc(var(--studio-height)+2.5rem)]'
          : '')
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 sm:px-4 sm:py-4">
        <div>
          <h2 className="text-tactical-text-strong text-section tracking-tight">
            {stockDesignName(item.chassis, numbered ? variant.name : '')}
          </h2>
          <div className="text-tactical-text-secondary text-sm">
            {!numbered && variant.name && `${variant.name} · `}
            {item.tonnage} t · {item.configuration}
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          {base && (
            <Button
              type="button"
              aria-pressed={compareOriginal}
              onClick={() => setCompare(compareOriginal ? 'off' : 'original')}
              className={pressedTint}
            >
              Compare Original
            </Button>
          )}
          <Button
            type="button"
            aria-pressed={compareMap}
            onClick={() => setCompare(compareMap ? 'off' : 'map')}
            className={pressedTint}
          >
            Compare Current Map
          </Button>
        </div>
      </div>
      <ComparisonStage
        pinOnPhone={pinOnPhone}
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
            paint={paint}
            loadout={loadout}
            fixed={board.parts}
          />
        )}
      </ComparisonStage>
      <div
        role="group"
        aria-labelledby={rotationLabel}
        className="bg-surface-deep border-tactical-border flex items-center gap-2 border-b px-3 pb-1 sm:px-4 sm:pb-3"
      >
        <span
          id={rotationLabel}
          className="text-tactical-text-secondary text-sm"
        >
          Rotation
        </span>
        <IconButton
          label="Rotate Left"
          icon="chevron-left"
          className="border-edge-press border"
          onClick={() => rotate(angle - 60)}
        />
        <input
          type="range"
          className={
            CONTROL_HEIGHT + ' min-w-0 flex-1 cursor-pointer accent-cyan-500'
          }
          aria-label="Rotate Models"
          min={0}
          max={359}
          value={angle}
          onChange={(e) => setAngle(e.currentTarget.valueAsNumber)}
        />
        <output className="text-tactical-text-secondary w-10 text-center text-sm tabular-nums">
          {angle}°
        </output>
        <IconButton
          label="Rotate Right"
          icon="chevron-right"
          className="border-edge-press border"
          onClick={() => rotate(angle + 60)}
        />
      </div>
      <div className="space-y-2 p-3 sm:p-4">
        <StockControls
          fixed={!!fixed || (!!active && studio.loading)}
          chassis={item.chassis}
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
        {fit && studio.armed && (
          <WeaponShapes designId={variant.id} fit={fit} />
        )}
        <div
          role="group"
          aria-label="Appearance"
          className="border-tactical-border space-y-2 border-t pt-2"
        >
          <AppearanceSelect
            designId={variant.id}
            onChange={() => {
              setPreviewing(undefined);
              setPicked(undefined);
              setShowInternals(false);
            }}
          />
          <ForcePaint />
        </div>
        <WorkshopView
          posture={posture}
          setPosture={setPosture}
          tabletop={tabletop}
          setTabletop={setTabletop}
          side={side}
          setSide={setSide}
          silhouette={silhouette}
          setSilhouette={setSilhouette}
          onReset={() => {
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
        />
        {fixed && models.some((m) => m.loading) && (
          <p role="status" className="text-tactical-text-secondary text-xs">
            Loading 3D model…
          </p>
        )}
        {broken.length + unarmed.length > 0 && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-2 text-sm"
          >
            <span>
              {original.failed
                ? 'Original model unavailable.'
                : broken.length
                  ? '3D model unavailable.'
                  : 'Weapon models unavailable. The body is shown without them.'}
            </span>
            <Button
              type="button"
              onClick={() => {
                for (const model of new Set([...broken, ...unarmed]))
                  model.retry();
              }}
            >
              {broken.length ? 'Retry Model' : 'Retry Weapons'}
            </Button>
          </div>
        )}
        {asset && <ModelSource asset={asset} designId={variant.id} />}
      </div>
    </section>
  );
}
