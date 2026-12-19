import type { IMountRecipe } from '../mounts/contract';

import { BODY_DIRECTORY, readBodyRecipe } from '../mounts/bodies';

const PILOTS = ['wsp-1', 'wsp-3a', 'wsp-3s', 'wsp-1l'];

/**
 * The Wasp's four approved pilot assemblies, with their approvals, on its
 * pilot seat, so a test does not move while sculptors add seats, designs and
 * approvals to the live file. Named, because every live assembly is approved.
 */
export function waspPilots(): IMountRecipe {
  const r = JSON.parse(
    JSON.stringify(readBodyRecipe(BODY_DIRECTORY + '/wasp-wsp-1l.json')),
  ) as IMountRecipe;
  const pilot = (id: string) => PILOTS.includes(id);
  r.seats = r.seats.filter(
    (s) => s.id === 'right-elbow',
  ) as IMountRecipe['seats'];
  r.assemblies = r.assemblies.filter((a) =>
    pilot(a.id),
  ) as IMountRecipe['assemblies'];
  r.approvals = r.approvals.filter((p) =>
    pilot(p.assembly),
  ) as IMountRecipe['approvals'];
  const pilots = PILOTS.join();
  if (
    r.assemblies.map((a) => a.id).join() !== pilots ||
    r.approvals.map((p) => p.assembly).join() !== pilots
  )
    throw Error('The live Wasp no longer approves the pilots ' + pilots);
  return r;
}
