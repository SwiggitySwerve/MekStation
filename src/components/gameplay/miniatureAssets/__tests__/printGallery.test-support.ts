/** The synthetic live-body tests model a pack with only the original Orion print. */
import type { IMiniaturePack } from '../pack';

const installed = jest.requireActual<IMiniaturePack>(
  '../../../../../public/miniatures/manifest.json',
);
export const print = 'orion-on1-k';
export const gallery: IMiniaturePack = {
  ...installed,
  bodies: installed.bodies.map((body) =>
    body.referenceId === print
      ? {
          ...body,
          defaultModel: print,
          models: body.models.filter((model) => model.id === print),
        }
      : body,
  ),
};
