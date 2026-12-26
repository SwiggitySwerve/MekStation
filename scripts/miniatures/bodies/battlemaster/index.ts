import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** BLR-1G. The hip belt and skirts stay below the rotating waist ring. */
export const battleMaster = sculptedBody(
  list,
  /^ct-(pelvis|hip|groin|skirt)/,
  [
    // Keep the canopy bands above the glass and both outer sockets open.
    'hd-band-1-rim',
    'hd-band-2-rim',
    'lt-bay',
    'rt-bay',
    'lt-sill',
    'rt-sill',
    'lt-port-1-rim',
    'rt-port-1-rim',
    'lt-frame-port-1',
    'rt-frame-port-1',
    'lt-spar',
    'rt-spar',
    // Hold the grip clear of the fist seat and keep both breast ducts visible.
    // Protecting the rear packs too would starve the cockpit of triangles.
    'lt-frame-duct',
    'rt-frame-duct',
    'ra-holder',
    'ra-frame-socket',
  ],
  'parts',
);
