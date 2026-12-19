/**
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/add-miniature-workshop/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 */
import Link from 'next/link';
import React, { useMemo, useRef, useState } from 'react';

import {
  armMountTrial,
  modelBody,
  stockModel,
} from '@/components/gameplay/miniatureAssets/catalog';
import {
  ModelThumbnail,
  useThumbnailFileCheck,
} from '@/components/gameplay/miniatureAssets/ModelThumbnail';
import { MountSwitch } from '@/components/gameplay/miniatureAssets/MountSwitch';
import { useEffectiveMiniatureChoices } from '@/components/gameplay/miniatureAssets/preferences';
import {
  workshopItems,
  type IWorkshopItem,
  type WorkshopEntry,
} from '@/components/gameplay/miniatureWorkshop/catalog';
import { ModelComparison } from '@/components/gameplay/miniatureWorkshop/ModelComparison';
import { MountUse } from '@/components/gameplay/miniatureWorkshop/MountUse';
import {
  matchesWorkshopQuery,
  matchingVariant,
} from '@/components/gameplay/miniatureWorkshop/stockVariants';
import { studyBuilders } from '@/components/gameplay/miniatureWorkshop/voxelStudies/registry';
import { AppIcon } from '@/components/ui/AppIcon';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

const PAGE_SIZE = 12;
/** Keep each mount on its actual stock variant, including the WSP-1 where
 * the representative of its body would otherwise be the WSP-1A. One lookup
 * per stock design, so hundreds of mounts stay linear. */
function mountItems(items: readonly IWorkshopItem[]): readonly IWorkshopItem[] {
  return items.flatMap((item) =>
    (item.variantIds ?? []).flatMap((id, i) => {
      if (
        !armMountTrial(id) ||
        !modelBody(id, item.tonnage, item.model.referenceId)
      )
        return [];
      const variant = item.variants[i];
      return [{ ...item, id, variant, variants: [variant], variantIds: [id] }];
    }),
  );
}
/** Search also names a mount by its own title. */
function namesMount(designId: string, query: string): boolean {
  const text = query.trim().toLowerCase();
  return !!text && !!armMountTrial(designId)?.name.toLowerCase().includes(text);
}
const field =
  'bg-tactical-surface border-tactical-border focus-visible:ring-tactical-primary text-tactical-text h-11 min-w-0 rounded-lg border px-3 text-sm focus-visible:ring-2';
const pageButton =
  'border-tactical-border focus-visible:ring-tactical-primary hover:bg-tactical-surface-raised grid size-11 place-items-center rounded-lg border disabled:opacity-40 focus-visible:ring-2';

/** What the page says once a model file is confirmed missing. Only a
 * development checkout can run the fetch command; a packaged or hosted
 * build may ship without the files and draws the built-in models. */
export function modelFilesNotice(development: boolean): React.ReactNode {
  return development ? (
    <>
      Some 3D model files are not installed. Run{' '}
      <code className="bg-tactical-surface-raised text-tactical-text rounded px-1.5 py-0.5 font-mono text-xs">
        npm run miniatures:fetch
      </code>{' '}
      to download them.
    </>
  ) : (
    'Some 3D model files are not included in this build. The built-in models are shown instead.'
  );
}

export default function MiniatureWorkshopPage({
  entries,
  development = process.env.NODE_ENV === 'development',
}: {
  readonly entries: readonly WorkshopEntry[];
  /** Chooses the missing-files wording; defaults to the running build. */
  readonly development?: boolean;
}): React.ReactElement {
  const viewer = useRef<HTMLDivElement>(null);
  const items = useMemo(() => workshopItems(entries), [entries]);
  const [query, setQuery] = useState('');
  const [layout, setLayout] = useState('');
  const [filter, setFilter] = useState<'all' | 'studies' | 'models' | 'mounts'>(
    'all',
  );
  const mounts = filter === 'mounts';
  const catalog = useMemo(
    () => (mounts ? mountItems(items) : items),
    [items, mounts],
  );
  const choices = useEffectiveMiniatureChoices();
  const [page, setPage] = useState(0);
  const [selection, setSelection] = useState('');
  // Choosing a mount card again returns to the complete previewed model,
  // even if this same design is showing an inspection of its internals.
  const [mountVisit, setMountVisit] = useState(0);
  // An explicit design choice; otherwise the design the search names.
  const [variantChoice, setVariantChoice] = useState('');
  // The model files are fetched apart from the manifests.
  const [filesMissing, checkThumbnail] = useThumbnailFileCheck();
  const filtered = useMemo(
    () =>
      catalog.filter(
        (item) =>
          (filter !== 'studies' || studyBuilders.has(item.model.referenceId)) &&
          (filter !== 'models' ||
            !!modelBody(item.id, item.tonnage, item.model.referenceId)) &&
          (!layout || item.configuration === layout) &&
          (matchesWorkshopQuery(item, query) ||
            (mounts && namesMount(item.id, query))),
      ),
    [catalog, layout, query, filter, mounts],
  );
  const visible = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const selected = filtered.find((item) => item.id === selection) ?? visible[0];
  const variantId = selected
    ? selected.variantIds?.includes(variantChoice)
      ? variantChoice
      : (matchingVariant(selected, query)?.id ?? selected.id)
    : '';
  // Only a card the player chose is previewed. Opening the filter shows the
  // first design as it currently appears in battle and loads no mount.
  const selectedMount =
    mounts && selected && selected.id === selection
      ? armMountTrial(selected.id)
      : undefined;
  const resetList = () => {
    setPage(0);
    setSelection('');
    setVariantChoice('');
  };
  return (
    <div className="text-tactical-text mx-auto max-w-[108rem] space-y-4 px-3 py-4 sm:px-5">
      <header className="flex flex-wrap items-center gap-3">
        <Link
          href="/gameplay"
          className={pageButton}
          aria-label="Back to gameplay"
        >
          <AppIcon name="chevron-left" />
        </Link>
        <div className="min-w-0 flex-1">
          <p className="text-tactical-primary text-[0.6875rem] font-semibold tracking-[0.17em] uppercase">
            Model review
          </p>
          <h1 className="text-tactical-text-strong text-xl font-semibold tracking-tight sm:text-2xl">
            Miniature Workshop
          </h1>
        </div>
      </header>
      {filesMissing && (
        <p
          role="status"
          className="text-tactical-text-secondary border-tactical-border rounded-xl border px-4 py-3 text-sm"
        >
          {modelFilesNotice(development)}
        </p>
      )}
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,1.18fr)_minmax(25rem,1fr)]">
        <div
          ref={viewer}
          tabIndex={-1}
          className="min-w-0 scroll-mt-16 outline-none"
        >
          {selected ? (
            <ModelComparison
              key={mounts ? selected.id + ':' + mountVisit : 'gallery'}
              item={selected}
              variantId={variantId}
              onVariant={setVariantChoice}
              preview={selectedMount?.id}
            />
          ) : (
            <div
              role="status"
              className="text-tactical-text-secondary border-tactical-border flex flex-col items-center gap-4 rounded-xl border py-10"
            >
              No matching miniatures
              <button
                className={field}
                type="button"
                onClick={() => {
                  setFilter('all');
                  setLayout('');
                  setQuery('');
                  resetList();
                }}
              >
                Clear filters
              </button>
            </div>
          )}
        </div>
        <section aria-label="Miniature catalog" className="min-w-0 space-y-3">
          <div className="flex min-w-0 flex-wrap gap-2">
            <input
              aria-label="Find a miniature"
              type="search"
              placeholder="Search chassis or model"
              className={field + ' flex-1 basis-40'}
              value={query}
              onChange={(e) => {
                setQuery(e.currentTarget.value);
                resetList();
              }}
            />
            <select
              className={field + ' min-w-32 pr-8'}
              aria-label="Body type"
              value={layout}
              onChange={(e) => {
                setLayout(e.currentTarget.value);
                resetList();
              }}
            >
              <option value="">All bodies</option>
              {Object.values(MechConfiguration).map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <p
              aria-live="polite"
              className="text-tactical-text-secondary min-w-0 flex-1 text-sm tabular-nums"
            >
              {filtered.length
                ? page * PAGE_SIZE +
                  1 +
                  '–' +
                  (page * PAGE_SIZE + visible.length) +
                  ' of ' +
                  filtered.length
                : '0 results'}
            </p>
            {(['models', 'mounts', 'studies'] as const).map((mode) => (
              <button
                key={mode}
                type="button"
                aria-pressed={filter === mode}
                onClick={() => {
                  setFilter(filter === mode ? 'all' : mode);
                  resetList();
                }}
                className={
                  field +
                  ' aria-pressed:border-tactical-primary aria-pressed:text-tactical-primary aria-pressed:bg-tactical-primary/10 flex shrink-0 items-center gap-1.5 px-2 text-xs'
                }
              >
                {mode === 'models' ? (
                  <>
                    <AppIcon name="mech" size="inline" /> 3D models
                  </>
                ) : mode === 'mounts' ? (
                  'Weapon mounts'
                ) : (
                  'Voxel studies'
                )}
              </button>
            ))}
            <button
              type="button"
              aria-label="Previous page"
              className={pageButton}
              disabled={!page}
              onClick={() => setPage((p) => p - 1)}
            >
              <AppIcon name="chevron-left" />
            </button>
            <button
              type="button"
              aria-label="Next page"
              className={pageButton}
              disabled={(page + 1) * PAGE_SIZE >= filtered.length}
              onClick={() => setPage((p) => p + 1)}
            >
              <AppIcon name="chevron-right" />
            </button>
          </div>
          <MountSwitch />
          {mounts && (
            <p className="text-tactical-text-secondary text-sm leading-relaxed">
              Choose a card to preview its weapon mount. Battle appearances
              change only when you choose Use in Battle.
            </p>
          )}
          {selected && selectedMount && (
            <MountUse
              designId={selected.id}
              designName={selected.chassis + ' ' + selected.variant}
              mount={selectedMount}
            />
          )}
          <div
            className={
              mounts
                ? 'grid grid-cols-2 gap-2 sm:grid-cols-3'
                : 'grid grid-cols-2 gap-2 min-[400px]:grid-cols-3 sm:grid-cols-4 lg:grid-cols-3 xl:grid-cols-4'
            }
          >
            {visible.map((item) => {
              const id =
                item.id === selected?.id
                  ? variantId
                  : (matchingVariant(item, query)?.id ?? item.id);
              const mount = mounts ? armMountTrial(id) : undefined;
              const asset =
                mount ??
                (filter === 'studies'
                  ? undefined
                  : stockModel(
                      id,
                      choices.get(id),
                      item.tonnage,
                      item.model.referenceId,
                    ));
              const inBattle = mount && choices.get(id) === mount.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  aria-label={
                    mount
                      ? 'Preview ' +
                        item.chassis +
                        ' ' +
                        item.variant +
                        ' · ' +
                        mount.name
                      : 'Inspect ' +
                        item.chassis +
                        ' ' +
                        item.configuration +
                        ' · ' +
                        item.tonnage +
                        ' t'
                  }
                  className="border-tactical-border bg-tactical-surface hover:border-tactical-primary/60 aria-pressed:border-tactical-primary aria-pressed:bg-tactical-primary/10 focus-visible:ring-tactical-primary flex min-w-0 flex-col items-center rounded-xl border px-1.5 pb-2 text-center focus-visible:ring-2"
                  aria-pressed={selected?.id === item.id}
                  onClick={() => {
                    if (mount) setMountVisit((visit) => visit + 1);
                    if (item.id !== selected?.id) setVariantChoice('');
                    setSelection(item.id);
                    if (
                      viewer.current &&
                      viewer.current.getBoundingClientRect().top < 0
                    ) {
                      viewer.current.focus({ preventScroll: true });
                      viewer.current.scrollIntoView?.({ block: 'start' });
                    }
                  }}
                >
                  <span className="block h-[clamp(5.75rem,12vh,8.75rem)] w-full">
                    {asset ? (
                      <ModelThumbnail
                        asset={asset}
                        className="size-full"
                        onUnavailable={checkThumbnail}
                      />
                    ) : (
                      <span
                        data-tactical-placeholder="true"
                        className="border-tactical-border/60 bg-tactical-surface-raised/40 text-tactical-text-secondary flex size-full items-center justify-center rounded-lg border text-xs"
                      >
                        No 3D model
                      </span>
                    )}
                  </span>
                  <span className="text-tactical-text-strong w-full text-sm leading-snug font-semibold break-words">
                    {item.chassis}
                    {mount && ' ' + item.variant}
                  </span>
                  <span className="text-tactical-text-secondary text-xs">
                    {mount
                      ? mount.name
                      : item.tonnage + ' t · ' + item.configuration}
                    {inBattle && (
                      <span className="text-tactical-primary">
                        {' '}
                        · In Battle
                      </span>
                    )}
                    {asset && !mount && (
                      <span className="text-tactical-primary"> · 3D</span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
}
