/**
 * Keep the identifying part visible when the same chassis appears on both
 * sides. Reserve short names first so a model code cannot collide with one.
 */
interface ILabelledUnit {
  readonly id: string;
  readonly name: string;
  /** The design alone, where `name` also tells the pilot. */
  readonly designName?: string;
  readonly side?: string;
}

/** The leading whole words that fit; empty when not even the first does. */
function leadingWords(name: string, limit: number): string {
  let fit = '';
  for (const word of name.split(' ')) {
    const next = fit ? `${fit} ${word}` : word;
    if (next.length > limit) break;
    fit = next;
  }
  return fit;
}

export function shortUnitLabels(
  units: readonly ILabelledUnit[],
  surface: 'rail' | 'pill' = 'rail',
): Map<string, string> {
  const limit = surface === 'pill' ? 12 : 9;
  const labels = new Map<string, string>();
  const used = new Set<string>();
  const candidates = units.map(({ id, name, designName }) => {
    // What follows a model in brackets is no part of the label: a name in the
    // design itself, "SCP-1N (Wendall 2)", or the pilot of a unit that does not
    // tell its design apart.
    const design = (designName ?? name)
      .trim()
      .replace(/(\S*\d\S*)\s+\([^()]*\)$/, '$1');
    const words = (design || 'Unit').split(/\s+/);
    // Strip an instance number first. Only a recognisable model or
    // configuration ends the chassis, so a callsign can span several words.
    if (words.length > 1 && /^\d+$/.test(words.at(-1)!)) words.pop();
    const last = words.at(-1)!;
    // "(LBX10)", "(Sappers 2315+)": what stands in brackets is no model.
    const hasModel =
      words.length > 1 &&
      (/^(?:\(?prime\)?|[a-z])$/i.test(last) ||
        (/\d/.test(last) && !last.endsWith(')')));
    const model = hasModel ? words.pop()! : '';
    const chassis = words.join(' ');
    const suffix = /-[a-z\d]{1,3}$/i.exec(chassis)?.[0];
    // A cut name ends before its brackets.
    const stem = chassis.replace(/\s+\(.*$/, '');
    return {
      id,
      chassis,
      stem,
      model: model.length > 1 ? model : '',
      short: suffix
        ? chassis.slice(0, 4) + suffix
        : leadingWords(stem, limit) || stem.slice(0, 7),
    };
  });
  for (const field of ['chassis', 'model', 'short'] as const) {
    const counts = new Map<string, number>();
    for (const item of candidates) {
      const key = item[field].toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    for (const item of candidates) {
      const key = item[field].toLowerCase();
      if (
        !key ||
        key.length > limit ||
        labels.has(item.id) ||
        used.has(key) ||
        counts.get(key) !== 1
      )
        continue;
      labels.set(item.id, item[field]);
      used.add(key);
    }
  }
  const ordinals = new Map<string, number>();
  // Each side counts by unit id, as the map's labels do (`deriveLabelNames`),
  // so "Atlas 2" is the same unit in both.
  const sides = [...new Set(units.map(({ side }) => side))];
  const sideOf = new Map(
    units.map(({ id, side }) => [id, sides.indexOf(side)]),
  );
  const counted = candidates.toSorted(
    (a, b) =>
      (sideOf.get(a.id) ?? 0) - (sideOf.get(b.id) ?? 0) ||
      (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  for (const { id, stem: name } of counted) {
    if (labels.has(id)) continue;
    // Leave room for the ordinal even on checked cells with a long name.
    // A pill has room for longer whole words than a rail cell.
    const words = surface === 'pill' ? leadingWords(name, limit - 2) : '';
    const stem = words || name.slice(0, 5).trimEnd();
    const key = stem.toLowerCase();
    const ordinal = (ordinals.get(key) ?? 0) + 1;
    ordinals.set(key, ordinal);
    labels.set(id, `${stem} ${ordinal}`);
  }
  return labels;
}

/**
 * Split an ordinal label from `shortUnitLabels` ("Marau 2") so a narrow cell
 * can truncate the stem and keep the distinguishing number.
 */
export function splitShortLabel(label: string): {
  readonly stem: string;
  readonly suffix: string | null;
} {
  const match = /^(.*\S)\s+(\d+)$/.exec(label);
  return match
    ? { stem: match[1], suffix: match[2] }
    : { stem: label, suffix: null };
}
