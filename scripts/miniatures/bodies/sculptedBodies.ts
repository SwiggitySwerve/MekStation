/** Every sculpted body by its name in the models repository. */
import type { ISculptedBody } from './sculpted';

import { cicada } from './cicada';
import { crusader } from './crusader';
import { enforcer } from './enforcer';
import { griffin } from './griffin';
import { phoenixHawk } from './phoenixhawk';
import { valkyrie } from './valkyrie';
import { vindicator } from './vindicator';

export const SCULPTED: Readonly<Record<string, ISculptedBody>> = {
  cicada,
  crusader,
  enforcer,
  griffin,
  phoenixhawk: phoenixHawk,
  valkyrie,
  vindicator,
};
