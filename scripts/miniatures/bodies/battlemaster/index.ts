import { sculptedBody } from '../sculpted';
import list from './parts.json';

/** BLR-1G. The hip belt and skirts stay below the rotating waist ring. */
export const battleMaster = sculptedBody(list, /^ct-(pelvis|hip|groin|skirt)/);
