import type { ICommandSubjectRef } from '@/types/command-screen';

import {
  disableDiagnosticCapture,
  enableDiagnosticCapture,
  getCapturedDiagnostics,
} from '@/utils/logger';

import {
  COMMAND_DIAGNOSTIC_SERVICE,
  logCommandDiagnostic,
  logInvalidCommandAction,
  logMalformedCommandPayload,
} from '../commandDiagnostics';

const subject: ICommandSubjectRef = {
  id: 'unit-atlas-1',
  type: 'unit',
  label: 'Atlas AS7-D',
};

describe('command diagnostics', () => {
  beforeEach(() => {
    enableDiagnosticCapture();
  });

  afterEach(() => {
    disableDiagnosticCapture(true);
  });

  it('logs preview creation and blocked preview rejection with shared metadata', () => {
    const preview = {
      commandId: 'combat.move.walk',
      previewId: 'preview-move-1',
      domain: 'combat',
      authority: 'player',
      subjectRefs: [subject],
    } as const;
    logCommandDiagnostic({
      ...preview,
      event: 'command_preview_created',
      status: 'ready',
      userVisibleStateChanged: false,
    });
    logCommandDiagnostic({
      ...preview,
      event: 'command_preview_rejected',
      status: 'blocked',
      reasonCodes: ['destination-occupied'],
      userVisibleStateChanged: false,
    });

    expect(getCapturedDiagnostics()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          service: COMMAND_DIAGNOSTIC_SERVICE,
          event: 'command_preview_created',
          level: 'info',
          entityIds: expect.objectContaining({
            commandId: 'combat.move.walk',
            previewId: 'preview-move-1',
            subjectId: 'unit-atlas-1',
          }),
          metadata: expect.objectContaining({
            domain: 'combat',
            commandId: 'combat.move.walk',
            subjectRefIds: ['unit-atlas-1'],
            reasonCodes: [],
            userVisibleStateChanged: false,
          }),
        }),
        expect.objectContaining({
          event: 'command_preview_rejected',
          level: 'warn',
          metadata: expect.objectContaining({
            status: 'blocked',
            reasonCodes: ['destination-occupied'],
            userVisibleStateChanged: false,
          }),
        }),
      ]),
    );
  });

  it('preserves reload validation metadata and links to the persisted result', () => {
    logCommandDiagnostic({
      event: 'command_reload_validated',
      commandId: 'combat.move.walk',
      domain: 'combat',
      status: 'committed',
      userVisibleStateChanged: true,
      ledgerRef: 'ledger-move-1',
      persistenceRef: 'event-command-result-1',
      metadata: { resultCount: 1 },
    });

    expect(getCapturedDiagnostics()).toMatchObject([
      {
        event: 'command_reload_validated',
        level: 'info',
        entityIds: {
          ledgerRef: 'ledger-move-1',
          persistenceRef: 'event-command-result-1',
        },
        metadata: {
          resultCount: 1,
          ledgerRef: 'ledger-move-1',
          persistenceRef: 'event-command-result-1',
        },
      },
    ]);
  });

  it('logs malformed payload and invalid action rejection without mutation claims', () => {
    logMalformedCommandPayload({
      commandId: 'mission-readiness.launch.campaign-1.contract-1',
      domain: 'mission-readiness',
      payloadKind: 'mission-launch-roster',
      subjectRefs: [{ id: 'campaign-1', type: 'campaign' }],
      reasonCodes: ['empty-roster'],
    });
    logInvalidCommandAction({
      commandId: 'starmap.travel.luthien',
      domain: 'starmap',
      subjectRefIds: ['campaign-1'],
      reasonCodes: ['destination-current-system'],
    });

    expect(getCapturedDiagnostics()).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          event: 'command_malformed_payload_rejected',
          level: 'warn',
          metadata: expect.objectContaining({
            payloadKind: 'mission-launch-roster',
            reasonCodes: ['empty-roster'],
            userVisibleStateChanged: false,
          }),
        }),
        expect.objectContaining({
          event: 'command_invalid_action_rejected',
          level: 'warn',
          metadata: expect.objectContaining({
            reasonCodes: ['destination-current-system'],
            userVisibleStateChanged: false,
          }),
        }),
      ]),
    );
  });
});
