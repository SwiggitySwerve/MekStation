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

import type { IEditedMiniatureProps } from './loadout/types';

import { modelBody, stockModel } from '../miniatureAssets/catalog';
import { liveBody } from '../miniatureAssets/liveBody';
import { useLiveModel } from '../miniatureAssets/useLiveModel';
import { useSelectedModel } from '../miniatureAssets/useSelectedModel';
import {
  indexWorkshop,
  modelConfiguration,
  type IWorkshopItem,
} from './catalog';
import { Sculpt } from './Sculpt';

type Bodies = ReturnType<typeof indexWorkshop>;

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
    return { item, defaultAsset, bareBody: body && liveBody(body) };
  }, [index, chassis, tonnage, configuration]);

  const bareBody = matched?.bareBody;
  const bare = useLiveModel(bareBody, 'studio', loadout.equipment, tonnage);
  const studio = useSelectedModel(
    bareBody ? undefined : matched?.defaultAsset,
    'studio',
  );

  if (index === undefined) {
    return (
      <span role="status" className="text-text-theme-secondary text-xs">
        Loading 3D model…
      </span>
    );
  }

  const { parts: fixed, loading } = bareBody ? bare : studio;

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
