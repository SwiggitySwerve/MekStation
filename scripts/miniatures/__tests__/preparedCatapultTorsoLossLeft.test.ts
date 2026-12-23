/**
 * Left arm and side-torso loss on the released Catapult C1, and the loss of both.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 *   Scenario: Side-torso loss on the Catapult C1
 */
import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';

import { BODY_SIDES } from '../gallery/bodySides';
import { describeTorsoLoss } from './torsoLossSuite.test-support';

jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {},
}));
jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.setTimeout(300_000);

describeWithModels('left torso loss on the released Catapult C1', () => {
  describeTorsoLoss(BODY_SIDES[0]);
});
