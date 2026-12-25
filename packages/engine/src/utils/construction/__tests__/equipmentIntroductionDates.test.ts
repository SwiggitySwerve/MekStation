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
