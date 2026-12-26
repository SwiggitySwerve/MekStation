import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** VLK-QA without its guns. */
export const valkyrie = sculptedBody(
  list,
  /^ct-(apron|tab|box-high|knob|frame-waist)/,
  ['ct-apron'],
);
