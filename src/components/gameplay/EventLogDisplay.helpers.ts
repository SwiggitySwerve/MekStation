import { GamePhase } from '@/types/gameplay';

export { formatEvent, getIconColor } from './EventLogDisplay.formatters';

interface IPhaseUiLabels {
  readonly displayName: string;
  readonly railLabel: string;
  readonly announcementLabel: string;
  readonly missingAction: string;
}

const PHASE_UI_LABELS: Partial<Record<GamePhase, IPhaseUiLabels>> = {
  [GamePhase.Initiative]: {
    displayName: 'Initiative',
    railLabel: 'Initiative',
    announcementLabel: 'Initiative phase',
    missingAction: 'initiative roll',
  },
  [GamePhase.Movement]: {
    displayName: 'Movement Phase',
    railLabel: 'Movement',
    announcementLabel: 'Movement phase',
    missingAction: 'movement',
  },
  [GamePhase.WeaponAttack]: {
    displayName: 'Weapon Attack Phase',
    railLabel: 'Weapon Attack',
    announcementLabel: 'Weapon attack phase',
    missingAction: 'weapon fire',
  },
  [GamePhase.PhysicalAttack]: {
    displayName: 'Physical Attack Phase',
    railLabel: 'Physical Attack',
    announcementLabel: 'Physical attack phase',
    missingAction: 'physical attack declaration',
  },
  [GamePhase.Heat]: {
    displayName: 'Heat Phase',
    railLabel: 'Heat',
    announcementLabel: 'Heat phase',
    missingAction: 'heat resolution',
  },
  [GamePhase.End]: {
    displayName: 'End Phase',
    railLabel: 'End',
    announcementLabel: 'End phase',
    missingAction: 'end-of-turn action',
  },
};

export function getPhaseDisplayName(phase: GamePhase): string {
  return PHASE_UI_LABELS[phase]?.displayName ?? 'Unknown Phase';
}

export function getPhaseRailLabel(phase: GamePhase): string {
  return PHASE_UI_LABELS[phase]?.railLabel ?? 'Phase';
}

export function getPhaseMissingActionLabel(phase: GamePhase): string {
  return PHASE_UI_LABELS[phase]?.missingAction ?? 'action';
}
