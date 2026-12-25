import fs from 'node:fs';
import path from 'node:path';

import { SourceProvenanceContract } from '@/types/contracts';

interface IConformanceCase {
  name: string;
  accepted: boolean;
  document: unknown;
}

const fixtures = JSON.parse(
  fs.readFileSync(
    path.join(__dirname, 'fixtures/source-provenance.json'),
    'utf8',
  ),
) as { originalBytesHex: string; cases: IConformanceCase[] };

describe('portable source provenance v1', () => {
  test.each(fixtures.cases)('$name (accepted=$accepted)', (fixture) => {
    const result = SourceProvenanceContract.safeParse(fixture.document);
    expect({ name: fixture.name, accepted: result.success }).toEqual({
      name: fixture.name,
      accepted: fixture.accepted,
    });
    if (result.success) {
      // A boundary must retain every source row and metadata value exactly.
      expect(result.data).toEqual(fixture.document);
      expect(
        SourceProvenanceContract.parse(JSON.parse(JSON.stringify(result.data))),
      ).toEqual(result.data);
    } else {
      expect(result.error.issues.length).toBeGreaterThan(0);
    }
  });
});
