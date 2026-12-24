import { Badge } from '@/components/ui';
import { PilotStatus } from '@/types/pilot';

export interface PilotStatusBadgeProps {
  status: PilotStatus;
  size?: 'sm' | 'md';
}

/**
 * Draws a pilot status as a coloured badge; a status missing from the table is
 * drawn slate with its raw value.
 */
export function PilotStatusBadge({
  status,
  size = 'md',
}: PilotStatusBadgeProps): React.ReactElement {
  const variants: Record<
    PilotStatus,
    { variant: 'emerald' | 'amber' | 'orange' | 'red' | 'slate'; label: string }
  > = {
    [PilotStatus.Active]: { variant: 'emerald', label: 'Active' },
    [PilotStatus.Injured]: { variant: 'orange', label: 'Injured' },
    [PilotStatus.MIA]: { variant: 'amber', label: 'MIA' },
    [PilotStatus.KIA]: { variant: 'red', label: 'KIA' },
    [PilotStatus.Retired]: { variant: 'slate', label: 'Retired' },
  };

  const { variant, label } = variants[status] || {
    variant: 'slate',
    label: status,
  };

  return (
    <Badge variant={variant} size={size}>
      {label}
    </Badge>
  );
}
