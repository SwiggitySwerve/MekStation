/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { fitMantisLance } from '../gallery/mantisLance';
import { fitVariantArmLaunchers } from '../gallery/variantArmLaunchers';
import { fitVariantAttachment } from '../gallery/variantAttachment';
import { fitVariantRail } from '../gallery/variantRail';
import { fitVariantShield } from '../gallery/variantShield';
import { fitVariantSpikes } from '../gallery/variantSpikes';
import { fitVariantSword } from '../gallery/variantSword';

jest.mock('../gallery/variantRail', () => ({ fitVariantRail: jest.fn() }));
jest.mock('../gallery/variantSword', () => ({ fitVariantSword: jest.fn() }));
jest.mock('../gallery/variantShield', () => ({ fitVariantShield: jest.fn() }));
jest.mock('../gallery/variantSpikes', () => ({ fitVariantSpikes: jest.fn() }));
jest.mock('../gallery/mantisLance', () => ({ fitMantisLance: jest.fn() }));
jest.mock('../gallery/variantArmLaunchers', () => ({
  fitVariantArmLaunchers: jest.fn(),
}));
jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const attempts = [
  fitVariantRail,
  fitVariantSword,
  fitVariantSpikes,
  fitVariantShield,
  fitMantisLance,
  fitVariantArmLaunchers,
] as const;
const fields = [
  'rail',
  'sword',
  'spikes',
  'shieldFit',
  'lance',
  'armLaunchers',
] as const;

function fixture(studio: string[] = [], board: string[] = []) {
  const roster = { warnings: [], loadout: [], unresolved: [] };
  const status = { weapons: [], issues: 1 };
  const item = {
    id: 'variant',
    roster,
    status,
    transfer: {},
    shieldSource: {},
  };
  const input = {
    body: {},
    choice: { asset: {}, geometry: {} },
    item,
    levels: {},
    directory: 'test',
    high: [],
    low: [],
    studio,
    board,
  } as unknown as Parameters<typeof fitVariantAttachment>[0];
  return { input, roster, status };
}

beforeEach(() => jest.resetAllMocks());

it.each(['studio', 'board'])(
  'offers every fit to a variant with a %s gap and keeps the gap',
  (level) => {
    const gap = ['missing:mount:Left Torso:small-laser:0'];
    const { input, roster } = fixture(
      level === 'studio' ? gap : [],
      level === 'board' ? gap : [],
    );
    const proof = { digest: 'armLaunchers' };
    expect(fitVariantAttachment(input)).toBeUndefined();
    for (const attempt of attempts) expect(attempt).toHaveBeenCalledTimes(1);
    jest.mocked(fitVariantArmLaunchers).mockReturnValue(proof as never);
    // A fit which judges no level of its own leaves the plain issues.
    expect(fitVariantAttachment(input)).toMatchObject({
      roster,
      studio: level === 'studio' ? gap : [],
      board: level === 'board' ? gap : [],
    });
  },
);

it('retains the original roster if no source can be authenticated', () => {
  const { input } = fixture();
  expect(fitVariantAttachment(input)).toBeUndefined();
  for (const attempt of attempts) expect(attempt).toHaveBeenCalledTimes(1);
});

it.each(fields)(
  'binds only the first verified %s fit to its own evidence and roster',
  (field) => {
    const { input, roster, status } = fixture();
    const attached = { ...roster, heldTool: 'matched' };
    const proof = { digest: field };
    const selected = fields.indexOf(field);
    const checked = { ...status, issues: 0 };
    const fit =
      field === 'armLaunchers'
        ? proof
        : { roster: attached, status: checked, proof, [field]: proof };
    (attempts[selected] as jest.Mock).mockReturnValue(fit);
    const found = fitVariantAttachment(input)!;
    expect(found.evidence).toEqual({ [field]: proof });
    expect(found.roster).toBe(field === 'armLaunchers' ? roster : attached);
    if (field === 'shieldFit' || field === 'spikes')
      expect(found.status).toBe(checked);
    if (field === 'armLaunchers') expect(found.status).toBe(status);
    for (const attempt of attempts.slice(selected + 1))
      expect(attempt).not.toHaveBeenCalled();
  },
);
