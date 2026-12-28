import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** VLK-QA without its guns. */
export const valkyrie = sculptedBody(
  list,
  /^ct-(apron|tab|box-high|knob|frame-waist)/,
  // Simplifying the panes or the mask separately buries glass behind armor.
  [
    'ct-apron',
    'hd-mask',
    'hd-glass',
    'hd-glass-1',
    'hd-glass-2',
    'hd-glass-3',
    'hd-glass-4',
  ],
);
