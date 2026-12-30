export type WeaponNameMode = 'compact' | 'full';

/** Keep the size, technology and model separate on the sheet and the wheel.
 * Never derive mount identity or a rules lookup from a display label. */
export function weaponDisplayName(name: string, context?: 'with-ammo'): string {
  // Make room for the shot count in the record. The wheel has its own
  // quantity column and can keep the familiar name.
  if (context === 'with-ammo' && name === 'Machine Gun') return 'MG';
  return (
    name
      // Split runs of joined words, leaving names like ProtoMech intact.
      .replace(/\b(?:[A-Z][a-z]+){3,}\b/g, (words) =>
        words.replace(/([a-z])([A-Z])/g, '$1 $2'),
      )
      .replace(/\bSubmachine ?Gun\b/i, 'SMG')
      .replace(
        /\b(Medium|Small|Large)(?= (?:Heavy |X-?Pulse |Pulse |Variable Speed Pulse )?Laser\b)/i,
        (size) => size[0].toUpperCase(),
      )
      .replace(/\bImproved\b/i, 'Imp.')
      .replace(/\bPrototype\b/i, 'Proto.')
      .replace(/\bTSEMP Repeating Cannon\b/i, 'TSEMP Repeater')
      .replace(/ \(Clan\)$/, ' (C)')
      .replace(/\bPop-up Mine\b/i, 'Mine')
  );
}
