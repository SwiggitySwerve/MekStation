/**
 * Derives the exact solo creation intent from the wizard's own state. The
 * server owns enrollment; this only refuses what it would refuse, in words
 * the player can act on, before anything is sent.
 */
import type { CampaignPreset } from '@/types/campaign/CampaignPreset';
import type { CampaignType } from '@/types/campaign/CampaignType';

import { reviewDraft } from '@/components/gameplay/campaignRules/ruleDisplay';
import { customEnrollmentRefusal } from '@/lib/campaign/wizard/customEnrollmentRefusal';
import {
  checkWizardAssignments,
  wizardPilotName,
} from '@/lib/campaign/wizard/wizardEnrollment';
import {
  soloEnrollmentSchema,
  type SoloEnrollment,
} from '@/types/campaign/SoloEnrollment';
import {
  DEFAULT_HOUSE_RULES_DRAFT,
  type HouseRulesDraft,
} from '@/types/gameplay/HouseRules';

import type {
  PilotAssignments,
  SelectedPilot,
  SelectedUnit,
} from './CreateCampaignPage.types';

/** Pinned defaults: a solo campaign needs no rule editing to be created. */
export const DEFAULT_SOLO_BATTLE_RULES = DEFAULT_HOUSE_RULES_DRAFT;

export interface ISoloEnrollmentDraft {
  readonly name: string;
  readonly description: string;
  readonly startDate: string;
  readonly campaignType: CampaignType;
  /** The House or Clan the force serves; empty when none is chosen. */
  readonly homeFaction?: string;
  readonly selectedPreset: CampaignPreset;
  readonly selectedUnits: readonly SelectedUnit[];
  readonly selectedPilots: readonly SelectedPilot[];
  readonly pilotAssignments: PilotAssignments;
  readonly battleRules: HouseRulesDraft;
}

export type SoloEnrollmentDerivation =
  | { readonly ok: true; readonly enrollment: SoloEnrollment }
  | { readonly ok: false; readonly issues: readonly string[] };

function rosterIssues(draft: ISoloEnrollmentDraft): string[] {
  const { selectedUnits, selectedPilots } = draft;
  const issues: string[] = [];
  if (selectedUnits.length === 0)
    issues.push('Add at least one unit to the roster.');
  if (selectedPilots.length === 0) issues.push('Add at least one pilot.');
  for (const unit of selectedUnits) {
    const refusal = customEnrollmentRefusal(unit);
    if (refusal) issues.push(refusal);
  }
  if (selectedUnits.length === 0 || selectedPilots.length === 0) return issues;
  // The server runs the same check and refuses its first issue.
  issues.push(
    ...checkWizardAssignments({
      pilotAssignments: draft.pilotAssignments,
      selectedPilots,
      selectedUnits,
    }).issues,
  );
  return issues;
}

function candidateEnrollment(draft: ISoloEnrollmentDraft): unknown {
  return {
    name: draft.name,
    description: draft.description,
    startDate: draft.startDate,
    campaignType: draft.campaignType,
    ...(draft.homeFaction ? { homeFaction: draft.homeFaction } : {}),
    selectedPreset: draft.selectedPreset,
    // Source and pinned revision travel whenever present: a custom design
    // without them would enroll as a different design.
    selectedUnits: draft.selectedUnits.map((unit) => ({
      id: unit.id,
      unitRef: unit.unitRef ?? '',
      ...(unit.unitSource === undefined ? {} : { unitSource: unit.unitSource }),
      ...(unit.sourceVersion === undefined
        ? {}
        : { sourceVersion: unit.sourceVersion }),
      name: unit.name,
      tonnage: unit.tonnage,
    })),
    selectedPilots: draft.selectedPilots.map((pilot, index) => ({
      id: pilot.id,
      name: wizardPilotName(index),
      ...(pilot.trade ? { trade: pilot.trade } : {}),
    })),
    pilotAssignments: { ...draft.pilotAssignments },
    selection: {
      baseId: draft.battleRules.baseId,
      baseVersion: draft.battleRules.baseVersion,
      overrides: { ...draft.battleRules.overrides },
    },
  };
}

const FIELD_LABELS: Readonly<Record<string, string>> = {
  name: 'Campaign name',
  description: 'Description',
  startDate: 'Start date',
  campaignType: 'Campaign type',
  homeFaction: 'Faction',
  selectedPreset: 'Preset',
  pilotAssignments: 'Pilot assignments',
};

function schemaIssue(
  draft: ISoloEnrollmentDraft,
  path: readonly PropertyKey[],
  message: string,
): string | null {
  const [field, index, key] = path;
  if (field === 'selectedUnits' && typeof index === 'number') {
    const unit = draft.selectedUnits[index];
    if (key === 'unitRef' && !unit?.unitRef)
      return `"${unit?.name ?? 'A unit'}" has no design to enroll.`;
    return `"${unit?.name ?? 'A unit'}" ${String(key ?? '')}: ${message}`;
  }
  // Empty rosters are already named by rosterIssues.
  if (field === 'selectedUnits' || field === 'selectedPilots') return null;
  if (field === 'selection') return `Battle rules: ${message}`;
  const label = FIELD_LABELS[String(field)] ?? path.join('.');
  return `${label}: ${message}`;
}

/** Every reason the server would refuse, or the exact enrollment to send. */
export function deriveSoloEnrollment(
  draft: ISoloEnrollmentDraft,
): SoloEnrollmentDerivation {
  const issues = rosterIssues(draft);
  const rules = reviewDraft(draft.battleRules);
  if (!rules.ok)
    issues.push(
      ...rules.errors.map((issue) => `Battle rules: ${issue.message}`),
    );
  const parsed = soloEnrollmentSchema.safeParse(candidateEnrollment(draft));
  if (!parsed.success) {
    for (const issue of parsed.error.issues) {
      const text = schemaIssue(draft, issue.path, issue.message);
      if (text && !issues.includes(text)) issues.push(text);
    }
  }
  if (issues.length > 0 || !parsed.success)
    return {
      ok: false,
      issues: issues.length > 0 ? issues : ['Check the campaign details.'],
    };
  return { ok: true, enrollment: parsed.data };
}
