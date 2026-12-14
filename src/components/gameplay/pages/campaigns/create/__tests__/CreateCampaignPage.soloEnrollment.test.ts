/**
 * Review-step refusals for the solo creation path, derived from the wizard's
 * own state before anything is sent.
 *
 * @spec openspec/specs/campaign-authority/spec.md
 */
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';

import {
  DEFAULT_SOLO_BATTLE_RULES,
  deriveSoloEnrollment,
  type ISoloEnrollmentDraft,
} from '../CreateCampaignPage.soloEnrollment';

function draft(overrides: Partial<ISoloEnrollmentDraft>): ISoloEnrollmentDraft {
  return {
    name: 'Gray Death',
    description: '',
    campaignType: CampaignType.HOUSE_COMMAND,
    selectedPreset: CampaignPreset.STANDARD,
    selectedUnits: [
      {
        id: 'unit-a',
        unitRef: 'atlas-as7-d',
        name: 'Atlas AS7-D',
        tonnage: 100,
      },
      {
        id: 'unit-b',
        unitRef: 'locust-lct-1v',
        name: 'Locust LCT-1V',
        tonnage: 20,
      },
    ],
    selectedPilots: [
      { id: 'pilot-1', name: 'MechWarrior 1' },
      { id: 'pilot-2', name: 'MechWarrior 2' },
    ],
    pilotAssignments: {},
    battleRules: DEFAULT_SOLO_BATTLE_RULES,
    ...overrides,
  };
}

describe('deriveSoloEnrollment assignments', () => {
  it('names every unassigned unit', () => {
    expect(deriveSoloEnrollment(draft({}))).toEqual({
      ok: false,
      issues: [
        'Assign a pilot to "Atlas AS7-D".',
        'Assign a pilot to "Locust LCT-1V".',
      ],
    });
  });

  it('pairs a lone unit with a lone pilot but sends the assignments as typed', () => {
    const derivation = deriveSoloEnrollment(
      draft({
        selectedUnits: [draft({}).selectedUnits[0]],
        selectedPilots: [draft({}).selectedPilots[0]],
      }),
    );
    expect(derivation.ok).toBe(true);
    if (derivation.ok)
      expect(derivation.enrollment.pilotAssignments).toEqual({});
  });

  // Ids such as `constructor` pass the id grammar but name inherited keys.
  it.each(['constructor', 'toString', 'valueOf'])(
    'names an unassigned unit with the id %s',
    (unitId) => {
      const base = draft({});
      expect(
        deriveSoloEnrollment(
          draft({
            selectedUnits: [
              { ...base.selectedUnits[0], id: unitId },
              base.selectedUnits[1],
            ],
            pilotAssignments: { 'unit-b': 'pilot-2' },
          }),
        ),
      ).toEqual({ ok: false, issues: ['Assign a pilot to "Atlas AS7-D".'] });
    },
  );
});
