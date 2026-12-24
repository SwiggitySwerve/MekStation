import type { Meta, StoryObj } from '@storybook/react';
import type { ReactElement, ReactNode } from 'react';

import { fn } from '@storybook/test';

import type { IExportableUnit, IImportHandlers } from '@/types/vault';

import { ExportDialog } from './ExportDialog';
import { ImportDialog } from './ImportDialog';

const sampleUnit: IExportableUnit = {
  id: 'unit-atlas-as7-d',
  name: 'Atlas AS7-D',
  chassis: 'Atlas',
  model: 'AS7-D',
  data: {
    tonnage: 100,
    battleValue: 1897,
    techBase: 'Inner Sphere',
  },
  source: 'storybook',
};

const importHandlers: IImportHandlers<IExportableUnit> = {
  checkExists: fn(async () => false),
  checkNameConflict: fn(async () => null),
  save: fn(async (item) => item.id),
};

const DialogStoryHost = ({
  children,
}: {
  children: ReactNode;
}): ReactElement => (
  <div className="bg-surface-deep min-h-[620px] p-8">{children}</div>
);

const meta: Meta<typeof ExportDialog> = {
  title: 'Vault/Dialogs',
  component: ExportDialog,
  tags: ['autodocs'],
  parameters: {
    layout: 'fullscreen',
  },
};

export default meta;
type Story = StoryObj<typeof ExportDialog>;

export const ExportLocked: Story = {
  render: () => (
    <DialogStoryHost>
      <ExportDialog
        isOpen
        onClose={fn()}
        contentType="unit"
        content={sampleUnit}
        onExportComplete={fn()}
      />
    </DialogStoryHost>
  ),
};

export const ImportBundle: Story = {
  render: () => (
    <DialogStoryHost>
      <ImportDialog
        isOpen
        onClose={fn()}
        handlers={importHandlers}
        onImportComplete={fn()}
      />
    </DialogStoryHost>
  ),
};
