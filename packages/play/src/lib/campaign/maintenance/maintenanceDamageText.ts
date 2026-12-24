/** The one short line that names everything a check broke. */
import type { IMaintenanceDamage } from '@/types/campaign/quality/IUnitQuality';

/**
 * Armor and structure points are summed with their places, then each lost
 * location and broken item is named: "3 armor (head, left arm), PPC broken
 * (right arm)".
 */
export function maintenanceDamageText(
  damages: readonly IMaintenanceDamage[],
  place: (location: string) => string,
): string {
  const points = (['armor', 'structure'] as const).flatMap((kind) => {
    const hurt = damages.filter(
      (damage) => damage.kind === kind && !damage.lost,
    );
    if (hurt.length === 0) return [];
    const total = hurt.reduce((sum, damage) => sum + damage.points, 0);
    const places = hurt.map(({ location }) => place(location)).join(', ');
    return [`${total} ${kind} (${places})`];
  });
  return [
    ...points,
    ...damages
      .filter(({ lost }) => lost)
      .map(({ location }) => `${place(location)} destroyed`),
    ...damages
      .filter(({ kind }) => kind === 'component')
      .map(({ name, location }) => `${name} broken (${place(location)})`),
  ].join(', ');
}
