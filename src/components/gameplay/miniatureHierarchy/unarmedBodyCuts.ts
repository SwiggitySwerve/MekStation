/**
 * The section cuts of the bodies MekStation models itself, by model id. A
 * section of such a body leaves in whole parts, which the plain biped planes
 * cannot do. The data is measured on the model files by
 * `scripts/miniatures/bodyCuts.ts`; it holds no connection points or guns.
 */
import type { ISectionCut } from './hardpointTypes';

import data from './data/unarmedBodyCuts.json';

const cuts = data as unknown as Readonly<
  Record<string, readonly ISectionCut[] | undefined>
>;

export function unarmedBodyCuts(
  modelId: string,
): readonly ISectionCut[] | undefined {
  return Object.hasOwn(cuts, modelId) ? cuts[modelId] : undefined;
}
