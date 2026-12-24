/**
 * The id the unit catalog gives an equipment name. The converter writes it for
 * every family; the capital BLK importer writes the same, because a capital
 * ship's Battle Value resolves its weapons by this id.
 */
function trimDashes(text: string): string {
  return text.replace(/-{2,}/g, '-').replace(/^-|-$/g, '');
}

/** The catalog id of an equipment name as a source file writes it. */
export function catalogEquipmentId(name: string): string {
  const id = trimDashes(
    name
      .toLowerCase()
      .replaceAll('(clan)', 'clan')
      .replaceAll('(is)', 'is')
      .replaceAll('(inner sphere)', 'is')
      .replace(/[/ ]/g, '-')
      .replace(/[()'"]/g, ''),
  )
    // New MTF display spellings of identities already used by the catalog.
    .replace(/^improved-atm-(3|6|9|12)$/, 'iatm-$1')
    .replace(/^(prototype-er-(?:small|medium)-laser)-cp$/, '$1')
    .replace(
      /^prototype-rocket-launcher-(10|15)$/,
      'clrocketlauncher$1prototype',
    )
    .replace(/^rifle-cannon,-(heavy|medium|light)$/, '$1-rifle');
  return id === 'primitive-prototype-autocannon-10' ? 'ac-10p' : id;
}
