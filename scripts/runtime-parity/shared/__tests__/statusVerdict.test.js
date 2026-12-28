import path from 'path';
// Loaded here so that its clean-up hook is registered outside the tests.
import '@testing-library/react';
import { getCanonicalUnitService } from '@/services/units/CanonicalUnitService';

/** The verdict the comparison with MegaMek records for a published design. */
// The observer first: its mocks must be in place before the app code loads.
import * as observer from '../status-observer';

const o = observer.create({
  repoRoot: path.resolve(__dirname, '../../../..'),
});

beforeAll(() => {
  global.fetch = o.transport;
});
afterEach(() => o.clear());

async function observe(unitId) {
  const index = await getCanonicalUnitService().getIndex({
    family: 'battlemechs',
    strict: true,
  });
  const entry = index.find((unit) => unit.id === unitId);
  const store = await o.openCanonical(entry);
  return o.observeStore(store);
}

// MegaMek's reasons: the small cockpit (3080 in 3071), the mace (3061 in 3053)
// and Composite, Reactive and CASE II (3061-3064 in 3054), TestMek.java:769-771.
it.each([
  ['cougar-xr', 'invalid'],
  ['cudgel-cdg-1b', 'invalid'],
  ['zeus-x-zeu-x', 'invalid'],
  ['cougar-x', 'valid'],
])(
  'calls %s %s, and the editor has no error on it',
  async (unitId, validity) => {
    const { observed, issues } = await observe(unitId);

    expect(observed.validity).toBe(validity);
    // Errors are what stop a save.
    expect(issues.filter((issue) => issue.channel === 'errors')).toEqual([]);
  },
  60_000,
);
