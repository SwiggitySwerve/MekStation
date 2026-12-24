/**
 * Catalog introduction dates corrected to pinned MegaMek 48fcb2f6 (owner standing approval
 * 2026-11-03). Java introduces equipment at its earliest advancement phase, prototype first
 * (TechAdvancement.java:691-698), five years earlier when that phase is approximate (:720-734).
 * Each fixture under fixtures/java-introduction-dates lists one batch: the catalog record, the
 * date the pinned-Java EquipmentDateProbe reports for its side, the Java type and its source lines.
 */
import { hash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

interface IntroductionDate {
  readonly file: string;
  readonly id: string;
  readonly year: number;
  readonly java: string;
  readonly citation: string;
}

const fixtures = join(__dirname, 'fixtures', 'java-introduction-dates');
const catalog = join(process.cwd(), 'public/data/equipment/official');
// One JSON row per line, one file per batch (probe-regenerated data).
const batches = new Map<string, IntroductionDate[]>(
  readdirSync(fixtures)
    .filter((file) => file.endsWith('.jsonl'))
    .map((file) => [
      file,
      readFileSync(join(fixtures, file), 'utf8')
        .split('\n')
        .filter((line) => line.trim())
        .map((line) => JSON.parse(line)),
    ]),
);
const rows = [...batches.values()].flat();

// Each batch corrects exactly the records it lists, once each.
const EXPECTED_BATCH_SIZES: Record<string, number> = {
  'missiles.jsonl': 156,
  'ballistic.jsonl': 89,
  'energy.jsonl': 29,
  'c3.jsonl': 8,
  'ecm-targeting.jsonl': 11,
  'missile-other.jsonl': 4,
};
it.each(Object.entries(EXPECTED_BATCH_SIZES))(
  '%s lists exactly %s distinct records',
  (file, size) => {
    const batch = batches.get(file) ?? [];
    expect(new Set(batch.map((row) => `${row.file}:${row.id}`)).size).toBe(
      size,
    );
    expect(batch).toHaveLength(size);
  },
);

const EXPECTED_BATCH_IDENTITIES: Record<
  string,
  { ids: number; sha256: string }
> = {
  'ballistic.jsonl': {
    ids: 87,
    sha256: '3c7789a07b62693a179818bcbffdb6baf7be79f7284ea2a819c06165a11934ce',
  },
  'energy.jsonl': {
    ids: 29,
    sha256: '3576a4eadcb994ee9ffee5927eb752dd3ce1cefb8486f822b1cf0b16a8e8c34c',
  },
  'c3.jsonl': {
    ids: 8,
    sha256: 'f409f658048f0d53ce58c0f01e1ec7642f2c9e4357f997a8b6e4b9329c2d4e14',
  },
  'ecm-targeting.jsonl': {
    ids: 11,
    sha256: '6ee31cf85235d712163c92a23a1293340bbbab5a936790c99f1b98e68dff30b4',
  },
  'missile-other.jsonl': {
    ids: 4,
    sha256: '901826740575a13f8b74b54b34b8cc9af91fe8b31dc54a4dc6f469a8a30018ab',
  },
};
it.each(Object.entries(EXPECTED_BATCH_IDENTITIES))(
  '%s pins exactly its audited equipment identities',
  (file, expected) => {
    const batch = batches.get(file) ?? [];
    expect(new Set(batch.map((row) => row.id)).size).toBe(expected.ids);
    const keys = batch.map((row) => `${row.file}:${row.id}`).sort();
    expect(hash('sha256', JSON.stringify(keys))).toBe(expected.sha256);
  },
);

interface CatalogDates {
  readonly id: string;
  readonly introductionYear?: number;
  readonly clanIntroductionYear?: number;
}
const items = new Map<string, CatalogDates[]>();
const itemsOf = (file: string) => {
  if (!items.has(file))
    items.set(
      file,
      JSON.parse(readFileSync(join(catalog, file), 'utf8')).items,
    );
  return items.get(file)!;
};

it.each(
  rows.map((row) => [row.id, row.year, row.java, row.citation, row.file]),
)('%s is introduced in %s (%s, %s)', (id, year, _java, citation, file) => {
  const copies = itemsOf(file as string).filter((item) => item.id === id);
  expect(copies.length).toBeGreaterThan(0);
  // A row of a Clan class holds the Clans' date, which a shared item states apart.
  const clan = String(citation).includes('/clan/');
  expect(
    copies.map(
      (item) => (clan && item.clanIntroductionYear) || item.introductionYear,
    ),
  ).toEqual(copies.map(() => year));
});
