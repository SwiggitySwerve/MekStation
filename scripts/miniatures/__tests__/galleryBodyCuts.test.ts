import { readFileSync } from 'node:fs';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';

import { BODY_CUTS_FILE, bodyCutsText } from '../bodyCuts';

// In the gallery part: the cut rules it imports are every gallery builder's.
itWithModels('keeps the committed section cuts of those bodies fresh', () => {
  expect(JSON.parse(bodyCutsText())).toEqual(
    JSON.parse(readFileSync(BODY_CUTS_FILE, 'utf8')),
  );
});
