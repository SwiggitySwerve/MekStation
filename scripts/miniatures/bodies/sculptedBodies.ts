/** Every sculpted body by its name in the models repository. */
import type { ISculptedBody } from './sculpted';

import { enforcer } from './enforcer';
import { griffin } from './griffin';
import { phoenixHawk } from './phoenixhawk';
import { valkyrie } from './valkyrie';
import { vindicator } from './vindicator';

export const SCULPTED: Readonly<Record<string, ISculptedBody>> = {
  enforcer,
  griffin,
  phoenixhawk: phoenixHawk,
  valkyrie,
  vindicator,
};

/** The sculpted body whose STL a recipe names, if it names one. */
export const sculptedFrom = ({
  sha256,
}: {
  readonly sha256: string;
}): ISculptedBody | undefined =>
  Object.values(SCULPTED).find((body) => body.sha256 === sha256);
