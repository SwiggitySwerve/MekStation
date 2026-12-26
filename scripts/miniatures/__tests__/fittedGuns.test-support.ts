/**
 * The guns of every loadout of a body as the game draws them, for stock
 * versions and custom loadouts alike.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type { IGunSizing } from '@/components/gameplay/miniatureAssets/weaponSize';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import {
  assembleCustomMount,
  type ICustomMountInput,
} from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';

import { hasFaces } from './meshRays.test-support';

/** A bare body and the loadouts to look at. */
export interface IFittedView extends Pick<
  ICustomMountInput,
  'assetId' | 'level' | 'tonnage' | 'table'
> {
  readonly surfaces: readonly IMiniatureSurface[];
  readonly loadouts: readonly {
    readonly id: string;
    readonly loadout: readonly IMiniatureMount[];
  }[];
}

export interface IDrawnGun {
  readonly seat: ISeatHardpoint;
  readonly style: ModuleStyle;
  readonly surfaces: readonly IMiniatureSurface[];
  /** What carries this gun, and any other on the same seat. */
  readonly supports: readonly IMiniatureSurface[];
  readonly sizing: IGunSizing;
}

export interface IFittedGuns {
  readonly id: string;
  readonly guns: readonly IDrawnGun[];
  /** What carries all of them. */
  readonly supports: readonly IMiniatureSurface[];
}

/** Every loadout with the guns it puts on the body. It throws where there is
 * nothing to look at: without loadouts, for a loadout without guns, and for a
 * gun which is left off, not drawn or drawn without any part. */
export function fittedGuns({
  loadouts,
  assetId,
  level,
  tonnage,
  table,
}: Omit<IFittedView, 'surfaces'>): IFittedGuns[] {
  if (!loadouts.length) throw Error(`${assetId} has no loadouts to look at`);
  return loadouts.map(({ id, loadout }) => {
    const guns: IDrawnGun[] = [];
    const supports: IMiniatureSurface[] = [];
    const { placements, leftOff } = assembleCustomMount(
      { assetId, level, tonnage, table, loadout, bodySurfaces: [] },
      (seat, styles, at, sizing) => {
        const hardware = seatHardware(seat, styles, at, sizing);
        supports.push(...hardware.supports);
        hardware.weapons.forEach((surfaces, i) => {
          if (!hasFaces(surfaces))
            throw Error(`${id} draws nothing on ${seat.id}`);
          guns.push({
            seat,
            style: styles[i],
            surfaces,
            supports: hardware.supports,
            sizing,
          });
        });
        return hardware;
      },
    );
    if (leftOff.length) throw Error(`${id} leaves off ${leftOff.join(', ')}`);
    if (!guns.length || guns.length !== placements.length)
      throw Error(`${id} draws ${guns.length} of ${placements.length} guns`);
    return { id, guns, supports };
  });
}
