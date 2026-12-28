import React from 'react';

import type { AppIconName } from '@/components/ui/AppIcon';

import {
  BattleAction,
  BattleDialog,
  BattleHeading,
  BattleRow,
} from './BattleWindow';

export function BattleOrderDialog({
  title,
  icon,
  subtitle,
  onClose,
  footer,
  children,
  'data-testid': testId,
}: React.PropsWithChildren<{
  readonly title: string;
  readonly icon: AppIconName;
  readonly subtitle: string;
  readonly onClose: () => void;
  readonly footer: React.ReactNode;
  readonly 'data-testid': string;
}>): React.ReactElement {
  return (
    <BattleDialog testId={testId} label={title} onCancel={onClose}>
      <BattleHeading icon={icon} label={title}>
        <BattleAction icon="close" label="Cancel" onClick={onClose} />
      </BattleHeading>
      <div data-battle-scroll="">
        <BattleRow>{subtitle}</BattleRow>
        {children}
      </div>
      <BattleRow className="justify-end">{footer}</BattleRow>
    </BattleDialog>
  );
}
