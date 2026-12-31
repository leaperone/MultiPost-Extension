import { PUBLISH_PROCESS_SCHEMA_VERSION } from './enums';
import type { PublishProcessEvent, PublishProcessEventInput } from './types';

export interface ProcessRecorderClock {
  now(): number;
  monotonicNow?(): number;
}

const defaultClock: ProcessRecorderClock = {
  now: () => Date.now(),
  monotonicNow: () => (typeof performance === 'undefined' ? Date.now() : performance.now()),
};

function randomEventId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `evt_${Math.random().toString(36).slice(2, 10)}_${Date.now().toString(36)}`;
}

export class PublishProcessRecorder {
  private sequence = 0;
  private readonly openSpans = new Map<string, { wall: number; monotonic: number }>();

  constructor(
    readonly traceId: string,
    private readonly batchId?: string,
    private readonly clock: ProcessRecorderClock = defaultClock,
  ) {}

  nextSequence(): number {
    this.sequence += 1;
    return this.sequence;
  }

  emit(input: PublishProcessEventInput): PublishProcessEvent {
    const startedAt = input.startedAt ?? this.clock.now();
    const event: PublishProcessEvent = {
      schemaVersion: PUBLISH_PROCESS_SCHEMA_VERSION,
      eventId: randomEventId(),
      traceId: this.traceId,
      batchId: this.batchId,
      sequence: this.nextSequence(),
      kind: input.kind,
      step: input.step,
      spanId: input.spanId,
      parentSpanId: input.parentSpanId,
      outcome: input.outcome,
      reasonCode: input.reasonCode,
      startedAt,
      endedAt: input.endedAt,
      durationMs: input.durationMs,
      platform: input.platform,
      producer: input.producer,
      mode: input.mode,
      result: input.result,
      diagnostics: input.diagnostics,
      metadata: input.metadata,
      decision: input.decision,
    };
    return event;
  }

  startSpan(
    step: PublishProcessEventInput['step'],
    spanId: string,
    rest: Omit<PublishProcessEventInput, 'kind' | 'step' | 'spanId' | 'startedAt'>,
  ): PublishProcessEvent {
    const startedAt = this.clock.now();
    this.openSpans.set(spanId, { wall: startedAt, monotonic: this.clock.monotonicNow?.() ?? startedAt });
    return this.emit({
      ...rest,
      kind: 'span_start',
      step,
      spanId,
      startedAt,
      outcome: rest.outcome ?? 'started',
    });
  }

  endSpan(
    step: PublishProcessEventInput['step'],
    spanId: string,
    rest: Omit<PublishProcessEventInput, 'kind' | 'step' | 'spanId' | 'startedAt' | 'endedAt' | 'durationMs'>,
  ): PublishProcessEvent {
    const start = this.openSpans.get(spanId);
    const startedAt = start?.wall ?? this.clock.now();
    const endedAt = Math.max(startedAt, this.clock.now());
    const durationMs = Math.max(
      0,
      Math.round((this.clock.monotonicNow?.() ?? endedAt) - (start?.monotonic ?? startedAt)),
    );
    this.openSpans.delete(spanId);
    return this.emit({
      ...rest,
      kind: 'span_end',
      step,
      spanId,
      startedAt,
      endedAt,
      durationMs,
    });
  }
}
