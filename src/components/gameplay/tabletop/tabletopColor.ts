/** Linear interpolation of the tabletop art's #rrggbb channels in sRGB space.
 * @spec openspec/specs/tactical-map-interface/spec.md
 */
export function tabletopChannels(
  hex: string,
): readonly [number, number, number] {
  const value = Number.parseInt(hex.slice(1, 7), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

export function tabletopHex(channels: readonly number[]): string {
  return `#${channels
    .map((c) =>
      Math.max(0, Math.min(255, Math.round(c)))
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

export function mixTabletopColor(from: string, to: string, t: number): string {
  const amount = Math.max(0, Math.min(1, t));
  const target = tabletopChannels(to);
  return tabletopHex(
    tabletopChannels(from).map(
      (value, i) => value + (target[i] - value) * amount,
    ),
  );
}

export function shadeTabletopColor(color: string, factor: number): string {
  return tabletopHex(tabletopChannels(color).map((value) => value * factor));
}
