/** Every sculpted body by its name in the models repository. */
import type { ISculptedBody } from './sculpted';

import { awesome } from './awesome';
import { banshee } from './banshee';
import { battleMaster } from './battlemaster';
import { centurion } from './centurion';
import { cicada } from './cicada';
import { crusader } from './crusader';
import { dragon } from './dragon';
import { enforcer } from './enforcer';
import { grasshopper } from './grasshopper';
import { griffin } from './griffin';
import { hatchetman } from './hatchetman';
import { hunchbackBody } from './hunchback/finishes';
import { phoenixHawk } from './phoenixhawk';
import { quickdraw } from './quickdraw';
import { stalker } from './stalker';
import { valkyrie } from './valkyrie';
import { vindicator } from './vindicator';
import { zeus } from './zeus';

export const FILE_SCULPTURES: Readonly<Record<string, ISculptedBody>> = {
  awesome,
  banshee,
  battlemaster: battleMaster,
  centurion,
  cicada,
  crusader,
  dragon,
  enforcer,
  grasshopper,
  griffin,
  hatchetman,
  phoenixhawk: phoenixHawk,
  quickdraw,
  stalker,
  valkyrie,
  vindicator,
  zeus,
};

/** All named sculptures, including the body built directly in code. */
export const SCULPTED: Readonly<Record<string, ISculptedBody>> = {
  ...FILE_SCULPTURES,
  hunchback: hunchbackBody,
};
