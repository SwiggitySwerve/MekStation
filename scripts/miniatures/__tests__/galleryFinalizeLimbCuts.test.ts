/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import {
  ChassisSource,
  SectionCutMode,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import type { GalleryTable } from '../gallery/refine';

import { finalizeLimbCuts } from '../gallery/finalizeLimbCuts';
import { mediumArmCuts } from '../gallery/mediumArmCuts';
import { refinedHipCuts } from '../gallery/refinedHipCuts';

jest.mock('../gallery/refinedHipCuts', () => ({ refinedHipCuts: jest.fn() }));
jest.mock('../gallery/mediumArmCuts', () => ({ mediumArmCuts: jest.fn() }));

const thigh: ISectionCut = {
  section: S.LEFT_THIGH,
  group: G.Lower,
  mode: SectionCutMode.CLIP_AND_CAP,
  plane: { point: [0, 0, 8], normal: [0, 0, -1] },
};
const arm: ISectionCut = {
  ...thigh,
  section: S.RIGHT_UPPER_ARM,
  group: G.Upper,
  plane: { point: [5, 0, 0], normal: [1, 0, 0] },
};
const table: GalleryTable = {
  version: 1,
  source: ChassisSource.GALLERY_CANDIDATE,
  configuration: MechConfiguration.BIPED,
  chassisId: 'fixture',
  sections: [S.LEFT_THIGH, S.RIGHT_UPPER_ARM],
  joints: [],
  hardpoints: [],
  sectionCuts: [thigh, arm],
};

beforeEach(() => {
  jest.mocked(refinedHipCuts).mockImplementation((_id, _body, cuts) => cuts);
  jest.mocked(mediumArmCuts).mockImplementation((_id, _body, cuts) => cuts);
});

it('keeps the original seated table and its diagnostics for an untouched print', () => {
  const old = ['cut-empty:left-thigh'];
  const verify = jest.fn(() => []);
  for (const original of [table, { ...table, sectionCuts: undefined }]) {
    const fit = finalizeLimbCuts(original, [], old, [], verify);
    expect(fit.table).toBe(original);
    expect(fit.sectionIssues).toBe(old);
    expect(verify).not.toHaveBeenCalled();
  }
});

it('checks the combined damage after fitting while keeping all seat references', () => {
  const moved: ISectionCut = {
    ...thigh,
    plane: { ...thigh.plane, point: [0, 0, 7] },
  };
  const extra = { ...arm, mode: SectionCutMode.REMOVE_SHELLS };
  jest.mocked(refinedHipCuts).mockReturnValueOnce([moved, arm]);
  jest
    .mocked(mediumArmCuts)
    .mockImplementationOnce((_id, _body, cuts) => [...cuts, extra]);
  const verify = jest.fn(() => ['cut-open:right-upper-arm@1']);
  const fit = finalizeLimbCuts(
    table,
    [],
    ['cut-empty:left-thigh'],
    [S.LEFT_THIGH],
    verify,
  );
  expect(fit.table.sectionCuts).toEqual([moved, arm, extra]);
  expect(fit.table.hardpoints).toBe(table.hardpoints);
  expect(fit.table.joints).toBe(table.joints);
  expect(fit.adjustedCuts).toEqual([S.LEFT_THIGH, S.RIGHT_UPPER_ARM]);
  expect(verify).toHaveBeenCalledTimes(1);
  expect(verify.mock.calls[0]).toEqual([fit.table]);
  expect(fit.sectionIssues).toEqual(['cut-open:right-upper-arm@1']);
  expect(table.sectionCuts).toEqual([thigh, arm]);
});
