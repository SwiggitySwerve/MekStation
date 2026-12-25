/**
 * The units of a new match with hidden information, as the server stores them.
 * The request's own ids can name a design, so they are not taken from it. Where
 * the units start is not either: see `hiddenDeployRow`.
 */
import type { IMatchUnitBootstrapEntry } from '@/lib/multiplayer/server/IMatchStore';

type Side = IMatchUnitBootstrapEntry['side'];

/**
 * Replaces each unit id with `<side>-<n>`, so it says nothing about the unit.
 * A pilot's designated target follows its new id.
 */
export function concealedRoster(
  entries: readonly IMatchUnitBootstrapEntry[],
): readonly IMatchUnitBootstrapEntry[] {
  const numbers = new Map<Side, number>();
  const ids = new Map<string, string>();
  const concealed = entries.map(({ startHex: _start, ...entry }) => {
    const number = (numbers.get(entry.side) ?? 0) + 1;
    numbers.set(entry.side, number);
    const unitId = `${entry.side}-${number}`;
    ids.set(entry.unitId, unitId);
    return { ...entry, unitId };
  });
  return concealed.map((entry) => {
    const target = ids.get(entry.designatedTargetId ?? '');
    return target ? { ...entry, designatedTargetId: target } : entry;
  });
}
