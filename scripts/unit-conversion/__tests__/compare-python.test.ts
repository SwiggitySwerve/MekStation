/** The comparison must notice every kind of difference, or a wrong port looks right. */
import {
  compareWithRecording,
  describeDifference,
  recordedReports,
} from '../compare-python';
import { withFiles } from './helpers';

const UNIT =
  '{\n  "id": "a",\n  "armor": {\n    "HEAD": 3\n  },\n  "t": 5.0\n}';
const ROWS = '{"path": "a", "unit": {"id": 1}}\n{"path": "b", "unit": null}\n';

const RECORDING = {
  'catalog/x/A.json': UNIT,
  'catalog/x/B.json': '{}',
  'strict/x/sources.ndjson': ROWS,
  'catalog/other/C.json': '{}',
};
const SCOPES = ['catalog/x', 'strict/x'];

function compare(changes: Readonly<Record<string, string | undefined>>) {
  const { 'catalog/other/C.json': _other, ...own } = RECORDING;
  const produced = new Map<string, string>();
  for (const [name, text] of Object.entries({ ...own, ...changes }))
    if (text !== undefined) produced.set(name, text);
  return withFiles(RECORDING, (folder) =>
    compareWithRecording(folder, SCOPES, produced),
  );
}

describe('Comparison with the Python recording', () => {
  it('passes equal files and leaves other families out', () => {
    expect(compare({})).toStrictEqual({ compared: 3, problems: [] });
  });

  it.each([
    [
      'one changed digit',
      UNIT.replace('3', '4'),
      'armor.HEAD: Python 3, TypeScript 4',
    ],
    [
      'a lost decimal point',
      UNIT.replace('5.0', '5'),
      't: Python 5.0, TypeScript 5',
    ],
    [
      'a changed letter',
      UNIT.replace('"a"', '"b"'),
      'id: Python "a", TypeScript "b"',
    ],
    [
      'a renamed key',
      UNIT.replace('HEAD', 'HEAP'),
      'armor.HEAD: Python has the key HEAD here, TypeScript HEAP',
    ],
    [
      'a missing key',
      UNIT.replace(',\n  "t": 5.0', ''),
      't: Python has the key t here, TypeScript nothing',
    ],
    [
      'only a changed space',
      UNIT.replace('"id": ', '"id":'),
      'character 9: Python " \\"a\\"',
    ],
    ['a missing line end', `${UNIT}\n`, `character ${UNIT.length}: Python ""`],
  ])('reports %s', (_name, text, message) => {
    const { compared, problems } = compare({ 'catalog/x/A.json': text });
    expect(compared).toBe(3);
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain(`catalog/x/A.json: ${message}`);
  });

  it('reports a missing and an extra file', () => {
    expect(compare({ 'catalog/x/B.json': undefined }).problems).toStrictEqual([
      'catalog/x/B.json: missing in TypeScript',
    ]);
    expect(compare({ 'catalog/x/D.json': '{}' }).problems).toStrictEqual([
      'catalog/x/D.json: not in the recording',
    ]);
  });

  it('expects the reports that the recording holds for the family', () => {
    const files = {
      'validation-output/blk-vehicle-parity.json': '{}',
      'validation-output/blk-vehicle-run-log.json': '{}',
      'validation-output/blk-capital-parity.json': '{}',
    };
    const names = (family: string) =>
      withFiles(files, (folder) => recordedReports(folder, family));
    expect(names('vehicles')).toStrictEqual([
      'validation-output/blk-vehicle-parity.json',
      'validation-output/blk-vehicle-run-log.json',
    ]);
    expect(names('capital')).toStrictEqual([
      'validation-output/blk-capital-parity.json',
    ]);
    expect(names('battlemechs')).toStrictEqual([]);
  });

  it('shows where two long texts part', () => {
    const long = (end: string) => `{"a": "${'x'.repeat(500)}${end}"}`;
    expect(describeDifference('a.json', long('1y'), long('2y'))).toBe(
      'a: character 501: Python "1y\\"", TypeScript "2y\\""',
    );
  });

  it('names the row and field in an NDJSON file', () => {
    const name = 'sources.ndjson';
    expect(
      describeDifference(name, ROWS, ROWS.replace('null', '{"id": 2}')),
    ).toBe('1 row(s) differ; row 2: unit: Python null, TypeScript {"id": 2}');
    expect(describeDifference(name, ROWS, ROWS.split('\n')[0] ?? '')).toContain(
      '2 row(s) differ; row 2',
    );
    expect(describeDifference(name, ROWS, `${ROWS}{}\n`)).toContain('row 3');
  });
});
