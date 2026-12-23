/**
 * Side-torso loss on the released Wasps that `mountWaspTorso.test.ts` leaves
 * out. The `gallery` name leaves this to Nightly Validation, which runs only
 * when it is dispatched.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 *   Requirement: Corrected damage cuts on reviewed bodies
 */
import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';

import { describeWaspTorsoLoss } from './waspTorsoSuite.test-support';

jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {},
}));
jest.setTimeout(300_000);

describeWithModels('side-torso loss on the other released Wasps', () => {
  describeWaspTorsoLoss('nightly');
});
