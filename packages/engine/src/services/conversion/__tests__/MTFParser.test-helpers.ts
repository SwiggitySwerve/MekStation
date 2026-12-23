/**
 * Completes a minimal MTF test fixture with the lines pinned MegaMek requires
 * (MtfFile.java: era 334, mass 363, jump mp 364, heat sinks 369, engine 399,
 * rules level 831, armor 474-532), so a fixture that tests something else
 * still parses. Only the lines the fixture lacks are added, before its text.
 */
export function withRequiredMtfLines(text: string): string {
  const has = (field: string) =>
    new RegExp(`^${field}:`, 'im').test(text.replace(/\r/g, ''));
  const config = /^Config:(.*)$/im.exec(text)?.[1] ?? '';
  const quad = config.includes('Quad');
  const armorSlots = [
    quad ? ['FLL', 'LA'] : ['LA', 'FLL'],
    quad ? ['FRL', 'RA'] : ['RA', 'FRL'],
    ['LT'],
    ['RT'],
    ['CT'],
    ['HD'],
    quad ? ['RLL', 'LL'] : ['LL', 'RLL'],
    quad ? ['RRL', 'RL'] : ['RL', 'RRL'],
    ...(config.includes('Tripod') ? [['CL']] : []),
    ['RTL'],
    ['RTR'],
    ['RTC'],
  ];
  const added = [
    ['era', '3025'],
    ['rules level', '2'],
    ['mass', '50'],
    ['engine', '200 Fusion Engine'],
    ['heat sinks', '10 Single'],
    ['jump mp', '0'],
    ...armorSlots
      .filter((codes) => !codes.some((code) => has(`${code} armor`)))
      .map((codes) => [`${codes[0]} armor`, '0']),
  ]
    .filter(([field]) => !has(field))
    .map(([field, value]) => `${field}:${value}`);
  return added.length ? `${added.join('\n')}\n\n${text}` : text;
}
