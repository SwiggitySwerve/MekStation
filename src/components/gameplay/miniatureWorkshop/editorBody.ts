/** The Customizer selects artwork without loading a saved construction.
 * @spec docs/miniature-weapon-mounts.md */
import type { IUnitIndexEntry } from '@/types/unit/UnitIndex';

import { matchesUnitFamily } from '@/types/unit/UnitIndex';
import { isBattleMechLikeUnitType } from '@/utils/unit/mekUnitTypeTokens';

import type { IMiniatureAsset, IMountBodyFiles } from '../miniatureAssets/pack';
import type { IFittedBody } from '../miniatureSwaps/fittedBody';
import type { IEditedMiniatureProps } from './loadout/types';

import { modelBody, stockModel } from '../miniatureAssets/catalog';
import { liveBody } from '../miniatureAssets/liveBody';
import { fittedBody } from '../miniatureSwaps/fittedBody';
import {
  indexWorkshop,
  modelConfiguration,
  type IWorkshopItem,
} from './catalog';

export interface IEditorBodyIndex {
  readonly bodies: ReturnType<typeof indexWorkshop>;
  readonly entries: readonly IUnitIndexEntry[];
}

export interface IEditorBody {
  readonly item: IWorkshopItem;
  readonly armory?: IFittedBody;
  readonly defaultAsset?: IMiniatureAsset;
  readonly bareBody?: IMountBodyFiles;
  readonly bodyPrint?: IMiniatureAsset;
}

/** Build once from the strict BattleMech index, without any unit files. */
export function indexEditorBodies(
  entries: readonly IUnitIndexEntry[],
): IEditorBodyIndex {
  return { bodies: indexWorkshop(entries), entries };
}

type EditorFrame = Pick<
  IEditedMiniatureProps,
  'chassis' | 'tonnage' | 'configuration' | 'sourceDefinition'
>;

/** Check uniqueness before matching the frame. A second row with another
 * chassis still makes the recorded ID ambiguous. */
function originalId(entries: readonly IUnitIndexEntry[], frame: EditorFrame) {
  const source = frame.sourceDefinition;
  if (
    source?.source !== 'canonical' ||
    (source.family !== undefined && source.family !== 'battlemechs') ||
    typeof source.id !== 'string' ||
    !source.id ||
    /\s/.test(source.id)
  )
    return;
  const matches = entries.filter((entry) => entry.id === source.id);
  const [entry] = matches;
  if (
    matches.length === 1 &&
    matchesUnitFamily(entry) &&
    isBattleMechLikeUnitType(entry.unitType) &&
    entry.chassis === frame.chassis.trim() &&
    entry.tonnage === frame.tonnage
  )
    return entry.id;
}

export function editorBody(
  index: IEditorBodyIndex,
  frame: EditorFrame,
): IEditorBody | undefined {
  const { chassis, tonnage, configuration } = frame;
  const found = index.bodies.get(chassis.trim())?.get(tonnage);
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
  const { referenceId } = found;
  const id = originalId(index.entries, frame);
  const exact = id
    ? fittedBody(id, undefined, tonnage, referenceId)
    : undefined;
  const armory =
    exact ?? fittedBody(referenceId, undefined, tonnage, referenceId);
  const defaultAsset =
    armory?.asset ?? stockModel(referenceId, undefined, tonnage, referenceId);
  // If the exact fit fails, show that same unarmed print, never a sibling.
  const body = exact ? undefined : modelBody(referenceId, tonnage, referenceId);
  const bareBody = body && liveBody(body);
  const bodyPrint = body?.models.find((m) => m.id === bareBody?.baseId);
  return { item, defaultAsset, bareBody, bodyPrint, armory };
}
