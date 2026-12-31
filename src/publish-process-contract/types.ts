import type {
  PublishProcessKind,
  PublishProcessOutcome,
  PublishProcessReason,
  PublishProcessStep,
  PublishProcessSurface,
} from './enums';
import { PUBLISH_PROCESS_SCHEMA_VERSION } from './enums';

export interface PublishProcessProducer {
  surface: PublishProcessSurface;
  version: string;
  scriptHash?: string;
  browserFamily?: string;
  browserMajor?: number;
}

export interface PublishProcessContentMetadata {
  textLength?: number;
  hasTitle?: boolean;
  mediaKind?: 'none' | 'image' | 'video' | 'audio' | 'mixed';
  mediaCount?: number;
  mediaDimensions?: Array<{ kind: 'image' | 'video' | 'audio'; width?: number; height?: number; durationSec?: number }>;
  imageCount?: number;
  videoCount?: number;
  coverFlags?: {
    hasCover?: boolean;
    hasHorizontalCover?: boolean;
    hasVerticalCover?: boolean;
    coverStagedOnly?: boolean;
  };
  videoWidth?: number;
  videoHeight?: number;
  videoDurationSec?: number;
  aspectRatioLabel?: 'portrait' | 'landscape' | 'square' | 'unknown';
}

export interface PublishProcessDecision {
  operation: string;
  confidence?: number;
  budgetRemaining?: number;
  round?: number;
  accepted: boolean;
  reasonCode: PublishProcessReason;
  continuePublishing: boolean;
}

export interface PublishProcessEvent {
  schemaVersion: typeof PUBLISH_PROCESS_SCHEMA_VERSION;
  eventId: string;
  traceId: string;
  batchId?: string;
  sequence: number;
  kind: PublishProcessKind;
  step: PublishProcessStep;
  spanId?: string;
  parentSpanId?: string;
  outcome?: PublishProcessOutcome;
  reasonCode?: PublishProcessReason;
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  platform?: string;
  producer: PublishProcessProducer;
  mode?: 'traditional' | 'agent' | 'hybrid';
  result?: { platformPostId?: string; postUrl?: string };
  diagnostics?: { outboxOverflow: number; outboxExpired: number };
  metadata?: PublishProcessContentMetadata;
  decision?: PublishProcessDecision;
}

export interface PublishProcessEventInput {
  traceId?: string;
  batchId?: string;
  kind: PublishProcessKind;
  step: PublishProcessStep;
  spanId?: string;
  parentSpanId?: string;
  outcome?: PublishProcessOutcome;
  reasonCode?: PublishProcessReason;
  startedAt?: number;
  endedAt?: number;
  durationMs?: number;
  platform?: string;
  producer: PublishProcessProducer;
  mode?: 'traditional' | 'agent' | 'hybrid';
  result?: { platformPostId?: string; postUrl?: string };
  diagnostics?: { outboxOverflow: number; outboxExpired: number };
  metadata?: PublishProcessContentMetadata;
  decision?: PublishProcessDecision;
}
