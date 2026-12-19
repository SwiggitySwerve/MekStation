/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-editor/spec.md */
import React, { useEffect, useMemo, useState } from 'react';

import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';
import { getWeightClass, WeightClass } from '@/types/enums/WeightClass';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';
import { logger } from '@/utils/logger';

import type { IEditedMiniatureProps } from './loadout/types';

import {
  indexWorkshop,
  modelConfiguration,
  type IWorkshopItem,
} from './catalog';
import { model, type Stance } from './recipe';
import { Sculpt } from './Sculpt';

type Bodies = ReturnType<typeof indexWorkshop>;
type FrameKey = Pick<
  IEditedMiniatureProps,
  'chassis' | 'tonnage' | 'configuration'
>;

/** Personal designs have no stock silhouette until all three keys agree. */
function customFrame({ tonnage, configuration }: FrameKey) {
  const weight = getWeightClass(tonnage);
  const light =
    weight === WeightClass.ULTRALIGHT || weight === WeightClass.LIGHT;
  const heavy =
    weight === WeightClass.ASSAULT || weight === WeightClass.SUPERHEAVY;
  const stance: Record<MechConfiguration, Stance> = {
    [MechConfiguration.QUAD]: heavy ? 'carrier' : 'prowler',
    [MechConfiguration.QUADVEE]: 'treads',
    [MechConfiguration.TRIPOD]: 'tripod',
    [MechConfiguration.LAM]: 'winged',
    [MechConfiguration.BIPED]: light ? 'runner' : heavy ? 'pillar' : 'stride',
  };
  const fourLegs =
    configuration === MechConfiguration.QUAD ||
    configuration === MechConfiguration.QUADVEE;
  return model(
    'custom-' + configuration + '-' + weight,
    stance[configuration],
    light ? 'wedge' : heavy ? 'castle' : 'block',
    fourLegs ? 'beak' : heavy ? 'hood' : 'visor',
    fourLegs
      ? ['none', 'none']
      : heavy
        ? ['gauntlet', 'gauntlet']
        : ['hand', 'hand'],
    ['slope', 'slope'],
    'vent',
    'brow',
  );
}

function editorBody(key: FrameKey, index: Bodies | null) {
  const found = index?.get(key.chassis.trim())?.get(key.tonnage);
  const matched =
    !!found && modelConfiguration(found.stance) === key.configuration;
  const recipe = matched ? found : customFrame(key);
  const item: IWorkshopItem = {
    ...key,
    model: recipe,
    id: recipe.referenceId,
    variant: '',
    variants: [],
  };
  return { item, matched };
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
  const frame = useMemo(
    () =>
      index === undefined
        ? undefined
        : editorBody({ chassis, tonnage, configuration }, index),
    [chassis, tonnage, configuration, index],
  );
  if (!frame)
    return (
      <span role="status" className="text-text-theme-secondary text-xs">
        Loading frame…
      </span>
    );
  return (
    <figure
      className="flex size-full min-h-0 flex-col"
      aria-label={`${chassis || 'Custom'} · ${configuration} · ${tonnage} t`}
    >
      <div className="min-h-0 flex-1">
        <Sculpt item={frame.item} angle={angle} loadout={loadout} />
      </div>
      {!frame.matched && (
        <figcaption className="text-text-theme-secondary pb-1 text-center text-xs">
          {index === null ? 'Catalog unavailable · ' : ''}Custom frame ·{' '}
          {configuration}
        </figcaption>
      )}
    </figure>
  );
}
