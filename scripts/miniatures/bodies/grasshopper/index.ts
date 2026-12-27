import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** GHR-5H. The head includes the open launcher cradle beside the eye. */
export const grasshopper = sculptedBody(list, /^ct-(pelvis|hip|groin|skirt)/);
