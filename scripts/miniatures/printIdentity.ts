/** @spec docs/miniature-weapon-mounts.md
 * Conversion, gallery preparation and offline verification must agree on
 * which source print, armor and stock assignments an installed model represents.
 */
import { isDeepStrictEqual } from 'node:util';

import type { IMiniatureAsset } from '@/components/gameplay/miniatureAssets/pack';

import type { IRecipe } from './recipes';

type Print = Pick<
  IMiniatureAsset,
  | 'id'
  | 'original'
  | 'source'
  | 'sourceHash'
  | 'attachment'
  | 'designId'
  | 'armorHash'
  | 'automaticFor'
  | 'unarmed'
>;
type Entry = Pick<
  IRecipe['models'][number],
  | 'id'
  | 'original'
  | 'sha256'
  | 'designId'
  | 'stockArmor'
  | 'automaticFor'
  | 'bare'
> &
  Pick<Print, 'attachment'>;

export function matchesPrint(
  asset: Print,
  entry: Entry,
  sourceId: string,
): boolean {
  return (
    asset.id === entry.id &&
    asset.source === sourceId &&
    asset.original === entry.original &&
    asset.sourceHash === entry.sha256 &&
    asset.armorHash === entry.stockArmor &&
    asset.unarmed === entry.bare &&
    isDeepStrictEqual(asset.automaticFor, entry.automaticFor) &&
    asset.designId === entry.designId &&
    asset.attachment?.original === entry.attachment?.original &&
    asset.attachment?.sha256 === entry.attachment?.sha256
  );
}

export function inspectPrint(
  asset: Print,
  entry: Entry,
  sourceId: string,
): void {
  if (!matchesPrint(asset, entry, sourceId))
    throw Error('Source identity mismatch for ' + asset.id);
}

export function inspectDefault(row: IRecipe, defaultModel: string): void {
  if (row.default && row.default !== defaultModel)
    throw Error('Wrong recipe default for ' + row.referenceId);
}
