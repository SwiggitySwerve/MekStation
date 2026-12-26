/** Every sculpted body by its name in the models repository. */
import type { ISculptedBody } from './sculpted';

import { centurion } from './centurion';
import { crusader } from './crusader';
import { enforcer } from './enforcer';
import { griffin } from './griffin';
import { phoenixHawk } from './phoenixhawk';
import { valkyrie } from './valkyrie';
import { vindicator } from './vindicator';

export const SCULPTED: Readonly<Record<string, ISculptedBody>> = {
  centurion,
  crusader,
  enforcer,
  griffin,
  phoenixhawk: phoenixHawk,
  valkyrie,
  vindicator,
};
