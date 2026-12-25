import type {
  RepairTicketKind,
  RepairTicketStatus,
} from '@/types/campaign/RepairTicket';

import {
  pilotStatusDisplayLabel,
  repairKindDisplayLabel,
  repairKindShortLabel,
  repairStatusDisplayLabel,
  repairWorkLabel,
  unitLocationDisplayLabel,
} from '@/components/campaign/campaignStatusLabels';
import { getPilotStatusStyles } from '@/components/campaign/RosterStateCards';
import { CampaignPilotStatus } from '@/types/campaign/CampaignPilotStatus';

describe('campaignStatusLabels', () => {
  it('labels every pilot status and falls back to an unknown raw value', () => {
    expect(
      Object.values(CampaignPilotStatus).map(pilotStatusDisplayLabel),
    ).toEqual([
      'Active',
      'Wounded',
      'Critical',
      'On Leave',
      'MIA',
      'KIA',
      'Retired',
      'Deserted',
    ]);
    expect(pilotStatusDisplayLabel('seconded' as CampaignPilotStatus)).toBe(
      'seconded',
    );
  });

  it('labels every repair kind in full and short preview copy', () => {
    const kinds: RepairTicketKind[] = [
      'armor',
      'structure',
      'component',
      'ammo',
      'heat-recovery',
    ];
    expect(kinds.map(repairKindDisplayLabel)).toEqual([
      'Armor',
      'Structure',
      'Component',
      'Ammunition',
      'Heat Recovery',
    ]);
    expect(kinds.map(repairKindShortLabel)).toEqual([
      'Armor',
      'Structure',
      'Component',
      'Ammo',
      'Heat recovery',
    ]);
    const unknown = 'coolant' as RepairTicketKind;
    expect(repairKindDisplayLabel(unknown)).toBe('coolant');
    expect(repairKindShortLabel(unknown)).toBe('Coolant');
  });

  it('calls lost troopers replacements, and names the troopers', () => {
    expect(repairWorkLabel({ kind: 'structure', location: 'platoon' })).toBe(
      'Replacements',
    );
    expect(repairWorkLabel({ kind: 'armor', location: 'trooper_2' })).toBe(
      'Armor',
    );
    expect(repairWorkLabel({ kind: 'structure', location: 'LA' })).toBe(
      'Structure',
    );
    expect(['platoon', 'trooper_2'].map(unitLocationDisplayLabel)).toEqual([
      'Troopers',
      'Trooper 2',
    ]);
  });

  it('labels every repair ticket status and falls back to the raw value', () => {
    const statuses: RepairTicketStatus[] = [
      'queued',
      'in-progress',
      'parts-needed',
      'completed',
      'cancelled',
    ];
    expect(statuses.map(repairStatusDisplayLabel)).toEqual([
      'Queued',
      'In Progress',
      'Parts Needed',
      'Completed',
      'Cancelled',
    ]);
    expect(repairStatusDisplayLabel('paused' as RepairTicketStatus)).toBe(
      'paused',
    );
  });

  it('keeps roster pilot badges on the shared labels with raw fallbacks', () => {
    expect(
      Object.values(CampaignPilotStatus).map((status) =>
        getPilotStatusStyles(status),
      ),
    ).toEqual([
      { badge: 'success', label: 'Active' },
      { badge: 'warning', label: 'Wounded' },
      { badge: 'red', label: 'Critical' },
      { badge: 'info', label: 'On Leave' },
      { badge: 'info', label: 'MIA' },
      { badge: 'red', label: 'KIA' },
      { badge: 'muted', label: 'retired' },
      { badge: 'muted', label: 'deserted' },
    ]);
  });
});
