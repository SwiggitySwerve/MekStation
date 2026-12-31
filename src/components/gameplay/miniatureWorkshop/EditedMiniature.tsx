/**
 * Customizer 3D miniature preview backed by real artist models (with live
 * custom hot-swap when a prepared bare body is available) and a clean
 * unavailable placeholder when no artist model exists.
 */
import React, { useEffect, useMemo, useState } from 'react';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { logger } from '@/utils/logger';

import type { IEditedMiniatureProps } from './loadout/types';

import { modelBody, modelCredit, stockModel } from '../miniatureAssets/catalog';
import { liveBody } from '../miniatureAssets/liveBody';
import { fittedBody } from '../miniatureSwaps/fittedBody';
import { useFittedModel, useWeaponFit } from '../miniatureSwaps/useFittedModel';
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
  onCredit,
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
    const bareBody = body && liveBody(body);
    const bodyPrint = body?.models.find((m) => m.id === bareBody?.baseId);
    const armory = fittedBody(
      found.referenceId,
      undefined,
      tonnage,
      found.referenceId,
    );
    return { item, defaultAsset, bareBody, bodyPrint, armory };
  }, [index, chassis, tonnage, configuration]);

  const { parts: fixed, loading } = useFittedModel(
    matched?.armory,
    useWeaponFit(matched?.armory, loadout.equipment, tonnage),
    { body: matched?.bareBody, print: matched?.defaultAsset },
    'studio',
    loadout.equipment,
    tonnage,
  );

  // What is drawn is the print itself, or a live body made from a print.
  const drawn = fixed?.[0]?.assetId;
  const shown =
    drawn && drawn === matched?.bareBody?.id
      ? matched.bodyPrint
      : drawn
        ? matched?.defaultAsset
        : undefined;
  const credit = shown && modelCredit(shown);
  useEffect(() => {
    onCredit?.(credit);
    return () => onCredit?.(undefined);
  }, [credit, onCredit]);

  if (index === undefined) {
    return (
      <span role="status" className="text-text-theme-secondary text-xs">
        Loading 3D model…
      </span>
    );
  }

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
