export {
  authorityHasControl,
  buildCoopCampaignAuthorityProjection,
  buildNetworkedTacticalAuthorityProjection,
} from './commandAuthorityProjection';
export {
  buildCommitDiagnosticMetadata,
  buildPreviewDiagnosticMetadata,
  canCommitPreview,
  previewHasBlockingReasons,
  projectCommandResultForPlayer,
} from '@/lib/command-screen/commandScreenProjection';

export {
  COMMAND_DIAGNOSTIC_SERVICE,
  logCommandCommitResult,
  logCommandDiagnostic,
  logCommandPreviewCreated,
  logCommandPreviewRejected,
  logCommandReloadValidated,
  logInvalidCommandAction,
  logMalformedCommandPayload,
} from '@/lib/command-screen/commandDiagnostics';
export {
  buildPlayerSafeCommandResultEvent,
  extractPlayerSafeCommandResults,
} from './networkedCommandResultSync';
