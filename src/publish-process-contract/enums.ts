export const PUBLISH_PROCESS_SCHEMA_VERSION = 1 as const;

export const PUBLISH_PROCESS_KIND = {
  spanStart: 'span_start',
  spanEnd: 'span_end',
  decision: 'decision',
  heartbeat: 'heartbeat',
  terminal: 'terminal',
  diagnostic: 'diagnostic',
} as const;

export type PublishProcessKind = (typeof PUBLISH_PROCESS_KIND)[keyof typeof PUBLISH_PROCESS_KIND];

export const PUBLISH_PROCESS_STEP = {
  traceCreated: 'trace_created',
  gateAdmission: 'gate_admission',
  taskHandoff: 'task_handoff',
  modelRound: 'model_round',
  pageOpen: 'page_open',
  textFill: 'text_fill',
  mediaUpload: 'media_upload',
  coverStaging: 'cover_staging',
  coverUpload: 'cover_upload',
  submit: 'submit',
  verify: 'verify',
  resultReport: 'result_report',
  cleanup: 'cleanup',
  interruption: 'interruption',
  injectorRun: 'injector_run',
} as const;

export type PublishProcessStep = (typeof PUBLISH_PROCESS_STEP)[keyof typeof PUBLISH_PROCESS_STEP];

export const PUBLISH_PROCESS_OUTCOME = {
  started: 'started',
  succeeded: 'succeeded',
  failed: 'failed',
  skipped: 'skipped',
  interrupted: 'interrupted',
  timedOut: 'timed_out',
  abandoned: 'abandoned',
  needsInput: 'needs_input',
  unknown: 'unknown',
} as const;

export type PublishProcessOutcome = (typeof PUBLISH_PROCESS_OUTCOME)[keyof typeof PUBLISH_PROCESS_OUTCOME];

export const PUBLISH_PROCESS_REASON = {
  none: 'none',
  userStopped: 'user_stopped',
  extensionRestarted: 'extension_restarted',
  providerFailed: 'provider_failed',
  executionFailed: 'execution_failed',
  unsupported: 'unsupported',
  configurationRequired: 'configuration_required',
  authenticationRequired: 'authentication_required',
  rateLimited: 'rate_limited',
  quotaExhausted: 'quota_exhausted',
  extensionUnavailable: 'extension_unavailable',
  tabClosed: 'tab_closed',
  disconnect: 'disconnect',
  modelStop: 'model_stop',
  budgetExceeded: 'budget_exceeded',
  validationRejected: 'validation_rejected',
  policyBlocked: 'policy_blocked',
  uploadTimeout: 'upload_timeout',
  submitNotFound: 'submit_not_found',
  verifyMismatch: 'verify_mismatch',
  ownerMismatch: 'owner_mismatch',
  outboxOverflow: 'outbox_overflow',
  outboxExpired: 'outbox_expired',
  orphanSuspected: 'orphan_suspected',
  manualPending: 'manual_pending',
  manualHandoff: 'manual_handoff',
  preparationFailed: 'preparation_failed',
  transportFailed: 'transport_failed',
  duplicateSuppressed: 'duplicate_suppressed',
  elementNotFound: 'element_not_found',
  waitTimeout: 'wait_timeout',
  staleTimeout: 'stale_timeout',
} as const;

export type PublishProcessReason = (typeof PUBLISH_PROCESS_REASON)[keyof typeof PUBLISH_PROCESS_REASON];

export const PUBLISH_PROCESS_SURFACE = {
  web: 'web',
  extension: 'extension',
  agentExtension: 'agent_extension',
  desktop: 'desktop',
  publishingAgent: 'publishing_agent',
} as const;

export type PublishProcessSurface = (typeof PUBLISH_PROCESS_SURFACE)[keyof typeof PUBLISH_PROCESS_SURFACE];
