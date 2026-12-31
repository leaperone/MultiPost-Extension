import { canonicalPublishPermalink } from './permalink';
import {
  PUBLISH_PROCESS_KIND,
  PUBLISH_PROCESS_OUTCOME,
  PUBLISH_PROCESS_REASON,
  PUBLISH_PROCESS_SCHEMA_VERSION,
  PUBLISH_PROCESS_STEP,
  PUBLISH_PROCESS_SURFACE,
} from './enums';
import type {
  PublishProcessContentMetadata,
  PublishProcessDecision,
  PublishProcessEvent,
  PublishProcessProducer,
} from './types';

const operations = [
  'FILL_TEXT',
  'SELECT_OPTION',
  'CLICK_NAVIGATION',
  'SCROLL_UP',
  'SCROLL_DOWN',
  'WAIT',
  'DONE',
  'BLOCKED',
  'UPLOAD_FILES',
] as const;
const families = ['chrome', 'chromium', 'edge', 'firefox', 'safari', 'electron', 'unknown'] as const;
const idPattern = /^[A-Za-z0-9_.:-]{1,160}$/u;
const versionPattern = /^(?:unknown|dev|fixture|test|v?\d[0-9A-Za-z.+_-]{0,63}|[a-f0-9]{7,64})$/u;
const platformNames: Record<string, string> = {
  哔哩哔哩: 'bilibili',
  'B 站': 'bilibili',
  抖音: 'douyin',
  小红书: 'rednote',
  快手: 'kuaishou',
  脸书: 'facebook',
};
function record(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function keys(value: Record<string, unknown>, allowed: readonly string[]): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}
function choice<T extends string>(value: unknown, allowed: readonly T[]): T | undefined {
  return allowed.find((item) => item === value);
}
function integer(value: unknown, max = Number.MAX_SAFE_INTEGER): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 && value <= max;
}
function finite(value: unknown, max: number): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= max;
}
function id(value: unknown): value is string {
  return typeof value === 'string' && idPattern.test(value);
}
function producer(value: unknown): PublishProcessProducer | undefined {
  if (!record(value) || !keys(value, ['surface', 'version', 'scriptHash', 'browserFamily', 'browserMajor'])) return;
  const surface = choice(value.surface, Object.values(PUBLISH_PROCESS_SURFACE));
  if (!surface || typeof value.version !== 'string' || !versionPattern.test(value.version)) return;
  const result: PublishProcessProducer = { surface, version: value.version };
  if (value.scriptHash !== undefined) {
    if (typeof value.scriptHash !== 'string' || !/^(?:unknown|fixture|test|[a-f0-9]{7,64})$/u.test(value.scriptHash))
      return;
    result.scriptHash = value.scriptHash;
  }
  if (value.browserFamily !== undefined) {
    if (typeof value.browserFamily !== 'string') return;
    const family = choice(value.browserFamily.toLowerCase(), families);
    if (!family) return;
    result.browserFamily = family;
  }
  if (value.browserMajor !== undefined) {
    if (!integer(value.browserMajor, 1000)) return;
    result.browserMajor = value.browserMajor;
  }
  return result;
}
function metadata(value: unknown): PublishProcessContentMetadata | undefined {
  if (
    !record(value) ||
    !keys(value, [
      'textLength',
      'hasTitle',
      'mediaKind',
      'mediaCount',
      'imageCount',
      'videoCount',
      'coverFlags',
      'videoWidth',
      'videoHeight',
      'videoDurationSec',
      'aspectRatioLabel',
      'mediaDimensions',
    ])
  )
    return;
  const result: PublishProcessContentMetadata = {};
  for (const field of ['textLength', 'mediaCount', 'imageCount', 'videoCount', 'videoWidth', 'videoHeight'] as const) {
    if (value[field] !== undefined) {
      const n = value[field];
      if (!integer(n, field === 'textLength' ? 10_000_000 : 100_000)) return;
      result[field] = n;
    }
  }
  if (value.hasTitle !== undefined) {
    if (typeof value.hasTitle !== 'boolean') return;
    result.hasTitle = value.hasTitle;
  }
  if (value.videoDurationSec !== undefined) {
    if (!finite(value.videoDurationSec, 604_800)) return;
    result.videoDurationSec = value.videoDurationSec;
  }
  if (value.mediaKind !== undefined) {
    const kind = choice(value.mediaKind, ['none', 'image', 'video', 'audio', 'mixed'] as const);
    if (!kind) return;
    result.mediaKind = kind;
  }
  if (value.aspectRatioLabel !== undefined) {
    const aspect = choice(value.aspectRatioLabel, ['portrait', 'landscape', 'square', 'unknown'] as const);
    if (!aspect) return;
    result.aspectRatioLabel = aspect;
  }
  if (value.mediaDimensions !== undefined) {
    if (!Array.isArray(value.mediaDimensions) || value.mediaDimensions.length > 16) return;
    const dimensions: NonNullable<PublishProcessContentMetadata['mediaDimensions']> = [];
    for (const item of value.mediaDimensions) {
      if (!record(item) || !keys(item, ['kind', 'width', 'height', 'durationSec'])) return;
      const kind = choice(item.kind, ['image', 'video', 'audio'] as const);
      if (!kind) return;
      const dimension: { kind: typeof kind; width?: number; height?: number; durationSec?: number } = { kind };
      for (const field of ['width', 'height'] as const) {
        if (item[field] !== undefined) {
          const n = item[field];
          if (!integer(n, 100_000)) return;
          dimension[field] = n;
        }
      }
      if (item.durationSec !== undefined) {
        if (!finite(item.durationSec, 604_800)) return;
        dimension.durationSec = item.durationSec;
      }
      dimensions.push(dimension);
    }
    result.mediaDimensions = dimensions;
  }
  if (value.coverFlags !== undefined) {
    if (
      !record(value.coverFlags) ||
      !keys(value.coverFlags, ['hasCover', 'hasHorizontalCover', 'hasVerticalCover', 'coverStagedOnly'])
    )
      return;
    const flags: NonNullable<PublishProcessContentMetadata['coverFlags']> = {};
    for (const field of ['hasCover', 'hasHorizontalCover', 'hasVerticalCover', 'coverStagedOnly'] as const) {
      if (value.coverFlags[field] !== undefined) {
        const flag = value.coverFlags[field];
        if (typeof flag !== 'boolean') return;
        flags[field] = flag;
      }
    }
    result.coverFlags = flags;
  }
  return result;
}
function decision(value: unknown): PublishProcessDecision | undefined {
  if (
    !record(value) ||
    !keys(value, [
      'operation',
      'confidence',
      'round',
      'accepted',
      'reasonCode',
      'continuePublishing',
      'budgetRemaining',
    ])
  )
    return;
  const operation = choice(value.operation, operations);
  const reasonCode = choice(value.reasonCode, Object.values(PUBLISH_PROCESS_REASON));
  if (!operation || !reasonCode || typeof value.accepted !== 'boolean' || typeof value.continuePublishing !== 'boolean')
    return;
  const result: PublishProcessDecision = {
    operation,
    reasonCode,
    accepted: value.accepted,
    continuePublishing: value.continuePublishing,
  };
  if (value.confidence !== undefined) {
    if (!finite(value.confidence, 1)) return;
    result.confidence = value.confidence;
  }
  if (value.budgetRemaining !== undefined) {
    if (!integer(value.budgetRemaining, 10_000)) return;
    result.budgetRemaining = value.budgetRemaining;
  }
  if (value.round !== undefined) {
    if (!integer(value.round, 10_000)) return;
    result.round = value.round;
  }
  return result;
}
export interface SanitizeProcessResult {
  event: PublishProcessEvent | null;
  droppedReason?: string;
}
/** Strict boundary parser. Unknown fields are rejected, never copied or recursively scrubbed. */
export function sanitizePublishProcessEvent(raw: unknown): SanitizeProcessResult {
  const reject = (droppedReason: string): SanitizeProcessResult => ({ event: null, droppedReason });
  if (
    !record(raw) ||
    !keys(raw, [
      'schemaVersion',
      'eventId',
      'traceId',
      'batchId',
      'sequence',
      'kind',
      'step',
      'spanId',
      'parentSpanId',
      'outcome',
      'reasonCode',
      'startedAt',
      'endedAt',
      'durationMs',
      'platform',
      'producer',
      'metadata',
      'decision',
      'mode',
      'result',
      'diagnostics',
    ])
  )
    return reject('invalid_shape');
  if (
    raw.schemaVersion !== PUBLISH_PROCESS_SCHEMA_VERSION ||
    !id(raw.eventId) ||
    !id(raw.traceId) ||
    !integer(raw.sequence) ||
    raw.sequence < 1
  )
    return reject('invalid_identity');
  const kind = choice(raw.kind, Object.values(PUBLISH_PROCESS_KIND));
  const step = choice(raw.step, Object.values(PUBLISH_PROCESS_STEP));
  const origin = producer(raw.producer);
  if (!kind || !step || !origin || !integer(raw.startedAt)) return reject('invalid_event');
  const event: PublishProcessEvent = {
    schemaVersion: 1,
    eventId: raw.eventId,
    traceId: raw.traceId,
    sequence: raw.sequence,
    kind,
    step,
    startedAt: raw.startedAt,
    producer: origin,
  };
  for (const field of ['spanId', 'parentSpanId', 'batchId'] as const) {
    if (raw[field] !== undefined) {
      const value = raw[field];
      if (!id(value)) return reject('invalid_id');
      event[field] = value;
    }
  }
  if (raw.platform !== undefined) {
    if (typeof raw.platform !== 'string') return reject('invalid_platform');
    const sourcePlatform = Object.hasOwn(platformNames, raw.platform) ? platformNames[raw.platform] : raw.platform;
    const short = sourcePlatform.replace(/^(?:DYNAMIC|VIDEO|ARTICLE|PODCAST)_/iu, '').toLowerCase();
    const platform = short === 'xiaohongshu' ? 'rednote' : short === 'twitter' ? 'x' : short;
    if (!/^[A-Za-z0-9_-]{1,100}$/u.test(platform)) return reject('invalid_platform');
    event.platform = platform;
  }
  if (raw.outcome !== undefined) {
    const value = choice(raw.outcome, Object.values(PUBLISH_PROCESS_OUTCOME));
    if (!value) return reject('invalid_outcome');
    event.outcome = value;
  }
  if (raw.reasonCode !== undefined) {
    const value = choice(raw.reasonCode, Object.values(PUBLISH_PROCESS_REASON));
    if (!value) return reject('invalid_reason');
    event.reasonCode = value;
  }
  if (raw.endedAt !== undefined) {
    if (!integer(raw.endedAt) || raw.endedAt < raw.startedAt) return reject('invalid_time');
    event.endedAt = raw.endedAt;
  }
  if (raw.durationMs !== undefined) {
    if (!integer(raw.durationMs, 31 * 86400_000)) return reject('invalid_duration');
    event.durationMs = raw.durationMs;
  }
  if (kind === 'span_start' && (!event.spanId || event.endedAt !== undefined)) return reject('invalid_span');
  if (
    kind === 'span_end' &&
    (!event.spanId ||
      event.endedAt === undefined ||
      event.durationMs === undefined ||
      !event.outcome ||
      event.outcome === 'started')
  )
    return reject('invalid_span');
  if (kind === 'terminal' && (!event.outcome || event.outcome === 'started')) return reject('invalid_terminal');
  if (raw.metadata !== undefined) {
    const value = metadata(raw.metadata);
    if (!value) return reject('invalid_metadata');
    event.metadata = value;
  }
  if (raw.decision !== undefined) {
    const value = decision(raw.decision);
    if (!value) return reject('invalid_decision');
    event.decision = value;
  }
  if (kind === 'decision' && !event.decision) return reject('missing_decision');
  if (raw.mode !== undefined) {
    const mode = choice(raw.mode, ['traditional', 'agent', 'hybrid'] as const);
    if (!mode) return reject('invalid_mode');
    event.mode = mode;
  }
  if (raw.diagnostics !== undefined) {
    if (
      !record(raw.diagnostics) ||
      !keys(raw.diagnostics, ['outboxOverflow', 'outboxExpired']) ||
      !integer(raw.diagnostics.outboxOverflow, 1_000_000_000) ||
      !integer(raw.diagnostics.outboxExpired, 1_000_000_000)
    )
      return reject('invalid_diagnostics');
    event.diagnostics = {
      outboxOverflow: raw.diagnostics.outboxOverflow,
      outboxExpired: raw.diagnostics.outboxExpired,
    };
  }
  if (raw.result !== undefined) {
    if (!record(raw.result) || !keys(raw.result, ['platformPostId', 'postUrl'])) return reject('invalid_result');
    const result: NonNullable<PublishProcessEvent['result']> = {};
    if (raw.result.platformPostId !== undefined) {
      if (typeof raw.result.platformPostId !== 'string' || !/^[A-Za-z0-9_.:-]{1,200}$/u.test(raw.result.platformPostId))
        return reject('invalid_post_id');
      result.platformPostId = raw.result.platformPostId;
    }
    if (raw.result.postUrl !== undefined) {
      if (typeof raw.result.postUrl !== 'string' || raw.result.postUrl.length > 2048) return reject('invalid_post_url');
      try {
        const url = new URL(raw.result.postUrl);
        if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443'))
          return reject('invalid_post_url');
        url.search = '';
        url.hash = '';
        result.postUrl = canonicalPublishPermalink(raw.result.postUrl, result.platformPostId)?.postUrl ?? url.href;
      } catch {
        return reject('invalid_post_url');
      }
    }
    event.result = result;
  }
  if (
    event.kind === 'terminal' &&
    event.step === 'result_report' &&
    event.outcome === 'succeeded' &&
    (!event.result?.platformPostId || !event.result.postUrl)
  )
    return reject('unverified_success');
  return { event };
}
export function assertNoRawLeakInPayload(payload: Record<string, unknown>): boolean {
  return sanitizePublishProcessEvent(payload).event !== null;
}
