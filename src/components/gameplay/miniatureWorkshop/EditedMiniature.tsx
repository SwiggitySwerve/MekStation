/**
 * Customizer 3D miniature preview backed by real artist models (with live
 * custom hot-swap when a prepared bare body is available) and a clean
 * unavailable placeholder when no artist model exists.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-editor/spec.md
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 */
import React, { useEffect, useMemo, useState } from 'react';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { logger } from '@/utils/logger';

import type { IMiniatureSurface } from '../miniatureAssets/format';
import type { IMountBodyFiles } from '../miniatureAssets/pack';
import type { IEditedMiniatureProps } from './loadout/types';

import { assembleCustomMount } from '../miniatureAssets/assembleCustomMount';
import {
  modelBody,
  mountBodyForBase,
  stockModel,
} from '../miniatureAssets/catalog';
import { loadBodySurfaces } from '../miniatureAssets/load';
import { useSelectedModel } from '../miniatureAssets/useSelectedModel';
import { PREPARED_HARDPOINTS } from '../miniatureHierarchy/preparedHardpointRegistry';
import {
  indexWorkshop,
  modelConfiguration,
  type IWorkshopItem,
} from './catalog';
import { Sculpt } from './Sculpt';

type Bodies = ReturnType<typeof indexWorkshop>;

function useBareBodySurfaces(body: IMountBodyFiles | undefined) {
  const [state, setState] = useState<{
    readonly bodyId?: string;
    readonly surfaces?: readonly IMiniatureSurface[];
    readonly failed: boolean;
  }>({ failed: false });

  useEffect(() => {
    if (!body) return;
    const controller = new AbortController();
    void loadBodySurfaces(body, 'studio', controller.signal)
      .then((loaded) => {
        if (!controller.signal.aborted) {
          setState({
            bodyId: body.id,
            surfaces: loaded,
            failed: !loaded?.length,
          });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setState({ bodyId: body.id, surfaces: undefined, failed: true });
        }
      });
    return () => controller.abort();
  }, [body]);

  if (!body) return { surfaces: undefined, loading: false, failed: false };
  if (state.bodyId !== body.id) {
    return { surfaces: undefined, loading: true, failed: false };
  }
  return { surfaces: state.surfaces, loading: false, failed: state.failed };
}

/** Only an index is needed. Never read the saved design over an unsaved edit. */
export function EditedMiniature({
  chassis,
  tonnage,
  configuration,
  angle,
  loadout,
}: IEditedMiniatureProps): React.ReactElement {
  const [index, setIndex] = useState<Bodies | null>();
  useEffect(() => {
    let live = true;
    void getCanonicalUnitService()
      .getIndex({ family: 'battlemechs', strict: true })
      .then((entries) => {
        if (live) setIndex(indexWorkshop(entries));
      })
      .catch((error: unknown) => {
        if (live) {
          logger.debug('Miniature catalog unavailable', error);
          setIndex(null);
        }
      });
    return () => {
      live = false;
    };
  }, []);

  const matched = useMemo(() => {
    if (!index) return undefined;
    const found = index.get(chassis.trim())?.get(tonnage);
    if (!found || modelConfiguration(found.stance) !== configuration) {
      return undefined;
    }
    const item: IWorkshopItem = {
      chassis,
      tonnage,
      configuration,
      model: found,
      id: found.referenceId,
      variant: '',
      variants: [],
    };
    const body = modelBody(found.referenceId, tonnage, found.referenceId);
    const defaultAsset = stockModel(
      found.referenceId,
      undefined,
      tonnage,
      found.referenceId,
    );
    const baseId = body?.defaultModel ?? defaultAsset?.id;
    const bareBody = baseId ? mountBodyForBase(baseId) : undefined;
    const table = baseId ? PREPARED_HARDPOINTS.table(baseId) : undefined;
    return { item, defaultAsset, bareBody, table };
  }, [index, chassis, tonnage, configuration]);

  const useBare = Boolean(matched?.bareBody && matched?.table);
  const bare = useBareBodySurfaces(useBare ? matched?.bareBody : undefined);
  const studio = useSelectedModel(
    useBare ? undefined : matched?.defaultAsset,
    'studio',
  );

  const assembledParts = useMemo(() => {
    if (
      !useBare ||
      !matched?.bareBody ||
      !matched?.table ||
      !bare.surfaces?.length
    ) {
      return undefined;
    }
    return assembleCustomMount({
      assetId: matched.bareBody.id,
      level: 'studio',
      bodySurfaces: bare.surfaces,
      table: matched.table,
      loadout: loadout.equipment,
      tonnage,
    }).parts;
  }, [useBare, matched, bare.surfaces, loadout.equipment, tonnage]);

  if (index === undefined) {
    return (
      <span role="status" className="text-text-theme-secondary text-xs">
        Loading 3D model…
      </span>
    );
  }

  const fixed = useBare ? assembledParts : studio.parts;
  const loading = useBare ? bare.loading : studio.loading;

  return (
    <figure
      className="flex size-full min-h-0 flex-col"
      aria-label={`${chassis || 'Custom'} · ${configuration} · ${tonnage} t`}
    >
      <div className="min-h-0 flex-1">
        {matched && fixed?.length ? (
          <Sculpt
            item={matched.item}
            angle={angle}
            loadout={loadout}
            fixed={fixed}
          />
        ) : (
          <div
            role="status"
            data-tactical-placeholder="true"
            className="text-text-theme-secondary flex size-full items-center justify-center p-4 text-center text-xs"
          >
            {loading
              ? 'Loading 3D model…'
              : index === null
                ? 'Miniature catalog unavailable.'
                : 'No 3D artist model available for this chassis.'}
          </div>
        )}
      </div>
    </figure>
  );
}
