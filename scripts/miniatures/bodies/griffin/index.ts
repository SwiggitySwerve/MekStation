import { partList, type IPart } from '../mesh';
import { arm } from './arms';
import { cockpit } from './cockpit';
import { leg } from './legs';
import { trunk } from './trunk';

export function griffin(): IPart[] {
  const { part, parts } = partList();
  trunk(part);
  cockpit(part);
  for (const s of [1, -1] as const) {
    leg(part, s);
    arm(part, s);
  }
  // The STL starts with the stationary assembly so both levels keep the
  // hip plates with the legs even where they rise above the turntable.
  const fixed = (p: IPart) => /^(rl-|ll-|ct-pelvis)/.test(p.name);
  return [...parts.filter(fixed), ...parts.filter((p) => !fixed(p))];
}
