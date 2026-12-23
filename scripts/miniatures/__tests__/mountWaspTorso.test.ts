/**
 * Side-torso loss on the released Wasps that PR Checks reads. The others are in
 * `galleryWaspTorso.test.ts`.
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

describeWithModels('side-torso loss on the released Wasps', () => {
  describeWaspTorsoLoss('pr');
});
