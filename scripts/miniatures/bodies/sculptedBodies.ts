/** Every sculpted body by its name in the models repository. */
import type { ISculptedBody } from './sculpted';

import { griffin } from './griffin';
import { phoenixHawk } from './phoenixhawk';
import { valkyrie } from './valkyrie';
import { vindicator } from './vindicator';

export const SCULPTED: Readonly<Record<string, ISculptedBody>> = {
  griffin,
  phoenixhawk: phoenixHawk,
  valkyrie,
  vindicator,
};
