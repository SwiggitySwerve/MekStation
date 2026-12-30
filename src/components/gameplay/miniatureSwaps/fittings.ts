/**
 * The weapon shapes MekStation models itself and the connection points of its
 * unarmed bodies. A point belongs to one place on one body. A shape belongs to
 * one weapon style and carries the pads by which it can be attached.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';

import type { IGeometryDigest } from '../miniatureAssets/pack';
import type { ModuleStyle } from '../miniatureAssets/weapons';
import type { FrameVec3 } from '../miniatureHierarchy/frames';
import type { AttachmentContact, SeatFace } from './seatFrame';

import manifest from '../../../../public/miniature-weapons/manifest.json';

export interface IWeaponShape {
  readonly id: string;
  readonly name: string;
  readonly style: ModuleStyle;
  readonly sourceHash: string;
  readonly contacts: readonly AttachmentContact[];
  /** The corners of its box, in its own axes. */
  readonly box: readonly [FrameVec3, FrameVec3];
  readonly board: IGeometryDigest;
  readonly studio: IGeometryDigest;
}

export interface IWeaponSeat {
  /** Unique on its body, such as `left-arm-1`. */
  readonly id: string;
  readonly location: MechLocation;
  /** The stock weapon this point was made for. A point without one was added
   * for the designs which carry more weapons, or carry them elsewhere. */
  readonly style?: ModuleStyle;
  readonly rear?: true;
  readonly face: SeatFace;
  readonly origin: FrameVec3;
  /** Where the armor is sloped: the way it faces. */
  readonly normal?: FrameVec3;
  /** Where the arm is turned: the way a weapon aims along the armor. */
  readonly forward?: FrameVec3;
  /** The shapes which were measured to stand well here, best first for each
   * style, as places in the list of shapes. No other shape is drawn here. */
  readonly fits: readonly number[];
}

export interface IWeaponFittings {
  readonly shapes: readonly IWeaponShape[];
  /** The points of each body, by the id of its unarmed model. */
  readonly bodies: readonly {
    readonly id: string;
    readonly seats: readonly IWeaponSeat[];
  }[];
}

/** JSON types every string and triple loosely. A test checks the file. */
export const WEAPON_FITTINGS = manifest as unknown as IWeaponFittings;

const byBody = new Map(WEAPON_FITTINGS.bodies.map((b) => [b.id, b.seats]));

export function bodySeats(modelId: string): readonly IWeaponSeat[] | undefined {
  return byBody.get(modelId);
}
