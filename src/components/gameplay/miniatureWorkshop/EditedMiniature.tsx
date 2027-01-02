/**
 * Customizer 3D miniature preview backed by real artist models (with live
 * custom hot-swap when a prepared bare body is available) and a clean
 * unavailable placeholder when no artist model exists.
 */
import React, { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { logger } from '@/utils/logger';

import type { IEditedMiniatureProps } from './loadout/types';

import { modelCredit } from '../miniatureAssets/catalog';
import { useFittedModel, useWeaponFit } from '../miniatureSwaps/useFittedModel';
import {
  editorBody,
  indexEditorBodies,
  type IEditorBodyIndex,
} from './editorBody';
import { InternalEquipment, WeaponOmissions } from './EquipmentInspection';
import { ModelEnlargement } from './ModelEnlargement';
import { Sculpt } from './Sculpt';

/** Only an index is needed. Never read the saved design over an unsaved edit. */
export function EditedMiniature({
  chassis,
  tonnage,
  configuration,
  sourceDefinition,
  angle,
  loadout,
  onCredit,
  inspectionTarget,
  enlargement,
}: IEditedMiniatureProps): React.ReactElement {
  const [index, setIndex] = useState<IEditorBodyIndex | null>();
  useEffect(() => {
    let live = true;
    void getCanonicalUnitService()
      .getIndex({ family: 'battlemechs', strict: true })
      .then((entries) => {
        if (live) setIndex(indexEditorBodies(entries));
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

  const matched = useMemo(
    () =>
      index
        ? editorBody(index, {
            chassis,
            tonnage,
            configuration,
            sourceDefinition,
          })
        : undefined,
    [index, chassis, tonnage, configuration, sourceDefinition],
  );

  const {
    parts: fixed,
    loading,
    armed,
    drawnFit,
    failed,
  } = useFittedModel(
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

  const notice =
    matched?.armory && fixed?.length && !armed ? (
      <p className="text-warning text-sm">
        Weapon models unavailable. The preview may omit weapons.
      </p>
    ) : drawnFit ? (
      // The editor already counts items still awaiting a location.
      <WeaponOmissions
        items={drawnFit.leftOff.filter((mount) => mount.location)}
      />
    ) : null;
  const picture =
    matched && fixed?.length ? (
      <Sculpt
        item={matched.item}
        angle={angle}
        loadout={loadout}
        fixed={fixed}
        drawnFit={drawnFit}
      />
    ) : null;

  return (
    <figure
      className="flex size-full min-h-0 flex-col"
      aria-label={`${chassis || 'Custom'} · ${configuration} · ${tonnage} t`}
    >
      {enlargement?.target &&
        picture &&
        createPortal(
          <ModelEnlargement
            title={enlargement.title}
            rotate={enlargement.rotate}
            angle={angle}
            step={enlargement.step}
            loadout={loadout}
            notice={notice}
          >
            {picture}
          </ModelEnlargement>,
          enlargement.target,
        )}
      {inspectionTarget &&
        createPortal(
          <>
            {notice}
            {loadout.showInternals && (
              <InternalEquipment
                equipment={loadout.equipment}
                selected={loadout.selectedInstanceId}
              />
            )}
          </>,
          inspectionTarget,
        )}
      <div className="min-h-0 flex-1">
        {picture ?? (
          <div
            role="status"
            data-tactical-placeholder="true"
            className="text-text-theme-secondary flex size-full items-center justify-center p-4 text-center text-xs"
          >
            {loading
              ? 'Loading 3D model…'
              : index === null
                ? 'Miniature catalog unavailable.'
                : failed
                  ? 'Miniature files unavailable.'
                  : 'No 3D artist model available for this chassis.'}
          </div>
        )}
      </div>
    </figure>
  );
}
