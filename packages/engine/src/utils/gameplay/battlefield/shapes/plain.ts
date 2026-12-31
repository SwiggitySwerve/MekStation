/** The shape of a plain. */
import type { IBattlefieldDraft } from '../draft';

import { addNoise } from './shapeTools';

/** Lays broad, shallow noise on the flat ground. */
export function plain(draft: IBattlefieldDraft): void {
  addNoise(draft, 6, 0.5 + draft.site.relief);
}
