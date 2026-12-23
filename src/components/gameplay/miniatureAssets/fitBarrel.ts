/**
 * Styles which end in a flaring bell. The gallery fit treats their reach
 * apart from a plain barrel's.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { ModuleStyle } from './weapons';

export function isBellNozzle(style: ModuleStyle): boolean {
  return (
    style === 'flamer.s1' ||
    style === 'flamer.er.s1' ||
    style === 'flamer.heavy.s2'
  );
}
