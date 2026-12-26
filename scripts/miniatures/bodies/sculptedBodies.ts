/** Every sculpted body by its name in the models repository. */
import type { ISculptedBody } from './sculpted';

import { griffin } from './griffin';
import { phoenixHawk } from './phoenixhawk';
import { valkyrie } from './valkyrie';

export const SCULPTED: Readonly<Record<string, ISculptedBody>> = {
  griffin,
  phoenixhawk: phoenixHawk,
  valkyrie,
};

/** The sculpted body whose STL a recipe names, if it names one. */
export const sculptedFrom = ({
  sha256,
}: {
  readonly sha256: string;
}): ISculptedBody | undefined =>
  Object.values(SCULPTED).find((body) => body.sha256 === sha256);
