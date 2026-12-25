/** Every sculpted body by its name in the models repository. */
import type { ISculptedBody } from './sculpted';

import { valkyrie } from './valkyrie';

export const SCULPTED: Readonly<Record<string, ISculptedBody>> = { valkyrie };
