/**
 * Lays out the capital sheet's inventory box in the blocks and columns of
 * MegaMekLab 62bf19360382 InventoryWriter: capital bays, AR10 munitions,
 * standard bays, grav decks, cargo, then fuel and features. Text only; every
 * figure arrives from the capital extractor.
 */
import type { ICapitalRecordSheetData } from '@/services/printing/recordsheet/dataExtractors.capital';

export interface InventoryLine {
  /** The first column: from the left edge of the box. */
  readonly text: string;
  readonly bold?: boolean;
  /** The cells are range brackets, set small so neighbours stay apart. */
  readonly small?: boolean;
  /** Further cells, each centred on a fraction of the box width. */
  readonly columns?: readonly { readonly at: number; readonly text: string }[];
  /** Source mounts this row stands for. */
  readonly sources?: readonly number[];
  /** A wrapped or listed line that stays on the page of the line above. */
  readonly cont?: boolean;
  /** A heading, never left at the foot of a page. */
  readonly head?: boolean;
  /** The column headings to repeat when a page starts inside this table. */
  readonly table?: readonly InventoryLine[];
}

/** Column centres of the bay tables (InventoryWriter.Column, aero positions). */
const AT = [0.49, 0.6, 0.69, 0.77, 0.85, 0.93];
/** Characters that fit a bay name column, and the whole box, at 6pt Arial. */
const NAME_CHARS = 33;
const BOX_CHARS = 65;

const cells = (values: readonly string[]) =>
  values.map((text, i) => ({ at: AT[i]!, text }));

/** Greedy word wrap; a longer single word stays whole and is condensed. */
function wrap(text: string, size: number): string[] {
  const out: string[] = [];
  let line = '';
  // A count stays beside its unit: "(32 rounds)" never splits.
  for (const word of text.split(/\s+(?!(?:rounds|missiles|Doors?)\))/)) {
    if (line && `${line} ${word}`.length > size) {
      out.push(line);
      line = word;
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out;
}

const plain = (
  text: string,
  extra: Partial<InventoryLine> = {},
): InventoryLine[] =>
  wrap(text, BOX_CHARS).map((part, i) => ({
    ...extra,
    // The mounts belong to the first line of a wrapped row, once.
    sources: i ? undefined : extra.sources,
    text: part,
    cont: i > 0,
  }));

/** Range headings and column headings of one bay table. */
function heading(title: string, ranges: readonly string[]): InventoryLine[] {
  return [
    {
      text: title,
      bold: true,
      head: true,
      small: true,
      columns: cells(['', '', ...ranges]),
    },
    {
      text: 'Bay',
      bold: true,
      head: true,
      cont: true,
      columns: cells(['Loc', 'Ht', 'SRV', 'MRV', 'LRV', 'ERV']),
    },
  ];
}

function bayTable(
  title: string,
  ranges: readonly string[],
  bays: ICapitalRecordSheetData['sheet']['capitalBays'],
): InventoryLine[] {
  if (!bays.length) return [];
  const table = heading(title, ranges);
  return [
    ...table,
    ...bays.flatMap((bay) =>
      bay.items
        .flatMap((item) =>
          wrap(item.text, NAME_CHARS).map((part, i) => ({
            // SVG drops plain leading spaces; these indent a wrapped name.
            text: i ? `\u00a0\u00a0\u00a0${part}` : part,
            sources: i ? undefined : item.sources,
          })),
        )
        .map((line, i) => ({
          ...line,
          table,
          cont: i > 0,
          columns: i
            ? undefined
            : cells([
                bay.location,
                bay.heat === undefined ? 'N/A' : String(bay.heat),
                ...bay.values,
              ]),
        })),
    ),
  ];
}

/** AR10InventoryEntry: the fixed table of AR10 missile types. */
const AR10: readonly InventoryLine[] = [
  {
    text: 'AR10 Munitions',
    bold: true,
    head: true,
    columns: cells(['Tons', 'Ht', 'SRV', 'MRV', 'LRV', 'ERV']),
  },
  ...[
    ['Killer Whale', '50', '20', '4'],
    ['White Shark', '40', '15', '3'],
    ['Barracuda', '30', '10', '2'],
  ].map(([name, tons, heat, av]) => ({
    text: name!,
    cont: true,
    columns: cells([tons!, heat!, av!, av!, av!, av!]),
  })),
];

/** The inventory box, block by block, with a blank line between blocks. */
export function capitalInventory(
  data: ICapitalRecordSheetData,
): InventoryLine[] {
  const { sheet } = data;
  const standard = bayTable(
    'Standard Scale',
    ['(1-6)', '(7-12)', '(13-20)', '(21-25)'],
    sheet.standardBays,
  );
  if (standard.length) {
    const notes = [
      ...sheet.footnotes,
      ...(sheet.standardBays.some((bay) => bay.values.includes(''))
        ? ['Blank values are not in MekStation weapon data.']
        : []),
    ];
    // Notes stay on the page of the last bay they explain.
    standard.push(
      ...notes.flatMap((note) =>
        plain(note).map((line) => ({ ...line, cont: true })),
      ),
    );
  }
  const decks = sheet.gravDecks.map(
    (size, i) => `Grav Deck #${i + 1}: ${size}-meters`,
  );
  const features = [
    ...(sheet.lithiumFusion ? [{ text: 'LF Battery', sources: [] }] : []),
    ...sheet.features,
  ];
  const footer: InventoryLine[] = [
    ...plain(
      `Fuel Points: ${data.fuel?.toLocaleString('en-US') ?? 'unavailable'}`,
    ),
    ...(features.length
      ? plain(`Features ${features.map((f) => f.text).join(', ')}`, {
          sources: features.flatMap((f) => f.sources),
        })
      : []),
    ...(data.unresolved.length
      ? plain(
          `${data.unresolved.length} unresolved mounts: weapon figures and affected arc heat unavailable.`,
        )
      : []),
  ];
  const blocks: (readonly InventoryLine[])[] = [
    bayTable(
      'Capital Scale',
      ['(1-12)', '(13-24)', '(25-40)', '(41-50)'],
      sheet.capitalBays,
    ),
    sheet.ar10 ? AR10 : [],
    standard,
    decks.length
      ? [
          { text: 'Grav Decks:', bold: true, head: true },
          ...decks.map((text) => ({ text })),
        ]
      : [],
    sheet.cargo.length
      ? [
          { text: 'Cargo:', bold: true, head: true },
          ...sheet.cargo.flatMap((text) => plain(text)),
        ]
      : [],
    footer,
  ];
  return blocks
    .filter((block) => block.length)
    .flatMap((block, i) => (i ? [{ text: '' }, ...block] : block));
}

/**
 * The rows of one page starting at `next`, and where the following page
 * starts. A wrapped row and a heading move whole to the next page, and a bay
 * table that continues repeats its headings. Nothing is dropped or shrunk.
 */
export function inventoryPage(
  lines: readonly InventoryLine[],
  next: number,
  capacity: number,
): { rows: InventoryLine[]; next: number } {
  const first = lines[next];
  const repeat = first?.table && !first.head ? first.table : [];
  let end = Math.min(lines.length, next + capacity - repeat.length);
  if (end < lines.length) {
    let cut = end;
    while (cut > next && (lines[cut]!.cont || lines[cut - 1]!.head)) cut--;
    if (cut > next) end = cut;
  }
  const rows = [...repeat, ...lines.slice(next, end)];
  while (lines[end] && lines[end]!.text === '') end++;
  return { rows, next: end };
}
