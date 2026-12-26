/** Every body with named parts: by its name in the models repository, or by
 * its name in build.ts when code here builds it. */
import type { ISculptedBody } from './sculpted';

import { griffin } from './griffin';
import { hunchbackBody } from './hunchback/finishes';
import { phoenixHawk } from './phoenixhawk';
import { valkyrie } from './valkyrie';
import { vindicator } from './vindicator';

export const SCULPTED: Readonly<Record<string, ISculptedBody>> = {
  griffin,
  hunchback: hunchbackBody,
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
