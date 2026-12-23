import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface ProbeDate {
  readonly file: string;
  readonly id: string;
  readonly year: number;
}
export const probeDates = ['ballistic', 'energy'].flatMap((batch) =>
  readFileSync(
    join(
      process.cwd(),
      `packages/engine/src/utils/construction/__tests__/fixtures/java-introduction-dates/${batch}.jsonl`,
    ),
    'utf8',
  )
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line) as ProbeDate),
);
export const probeIntroduction = (id: string): number => {
  const row = probeDates.find((row) => row.id === id);
  if (!row) throw new Error(`Missing introduction probe date: ${id}`);
  return row.year;
};
