import { HEX_SIZE } from '@/constants/hexMap';

import { TABLETOP_DEPTH } from '../HexMapDisplay/projection';

// Token geometry — rectangular body fits inside the hex.
export const BODY_W = HEX_SIZE * 0.9;
export const BODY_H = HEX_SIZE * 0.6;
export const RING_R = HEX_SIZE * 0.65;

// Keep the front dart outside the sign and short of the next hex.
export const VEHICLE_TABLETOP_BOUNDS = {
  top: -RING_R * TABLETOP_DEPTH - 3,
  bottom: RING_R * TABLETOP_DEPTH + 3,
  halfWidth: RING_R + 3,
};
