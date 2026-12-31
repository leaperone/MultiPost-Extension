import {
  PUBLISH_PROCESS_KIND,
  PUBLISH_PROCESS_OUTCOME,
  PUBLISH_PROCESS_REASON,
  type PublishProcessStep,
} from './enums';
import type { PublishProcessEvent } from './types';

export interface ProcessSpanView {
  spanId: string;
  step: PublishProcessStep;
  startedAt: number;
  endedAt?: number;
  durationMs?: number;
  outcome?: string;
  reasonCode?: string;
  open: boolean;
}

export interface ProcessReplaySummary {
  traceId: string;
  eventCount: number;
  openSpans: ProcessSpanView[];
  orphanReason?: string;
  terminalOutcome?: string;
  sortedEvents: PublishProcessEvent[];
}

export function dedupeProcessEvents(events: PublishProcessEvent[]): PublishProcessEvent[] {
  const map = new Map<string, PublishProcessEvent>();
  for (const event of events) {
    const key = `${event.traceId}:${event.eventId}`;
    const existing = map.get(key);
    if (!existing || event.sequence >= existing.sequence) map.set(key, event);
  }
  return [...map.values()].sort((a, b) => a.sequence - b.sequence);
}

export function buildProcessReplay(
  events: PublishProcessEvent[],
  traceId: string,
  options: { now?: number; orphanAfterMs?: number } = {},
): ProcessReplaySummary {
  const sortedEvents = dedupeProcessEvents(events.filter((event) => event.traceId === traceId));
  const spans = new Map<string, ProcessSpanView>();
  let terminalOutcome: string | undefined;
  for (const event of sortedEvents) {
    if (event.kind === PUBLISH_PROCESS_KIND.terminal && event.outcome) {
      terminalOutcome = event.outcome;
    }
    if (!event.spanId) continue;
    const current = spans.get(event.spanId) ?? {
      spanId: event.spanId,
      step: event.step,
      startedAt: event.startedAt,
      open: true,
    };
    if (event.kind === PUBLISH_PROCESS_KIND.spanStart) {
      current.step = event.step;
      current.startedAt = event.startedAt;
      current.open = true;
    }
    if (event.kind === PUBLISH_PROCESS_KIND.spanEnd) {
      current.endedAt = event.endedAt ?? event.startedAt;
      current.durationMs = event.durationMs;
      current.outcome = event.outcome;
      current.reasonCode = event.reasonCode;
      current.open = false;
    }
    spans.set(event.spanId, current);
  }
  const latestTerminal = sortedEvents.filter((event) => event.kind === 'terminal').at(-1)?.sequence ?? 0;
  const restartedWork = sortedEvents.some(
    (event) =>
      event.sequence > latestTerminal && event.kind === 'span_start' && !['cleanup', 'verify'].includes(event.step),
  );
  if (restartedWork) terminalOutcome = undefined;
  const openSpans = [...spans.values()].filter((span) => span.open);
  let orphanReason: string | undefined;
  const last = sortedEvents.at(-1);
  const lastAt = last ? (last.endedAt ?? last.startedAt) : 0;
  const stateEvent = [...sortedEvents]
    .reverse()
    .find((event) => event.step !== 'cleanup' && event.kind !== 'heartbeat');
  const waitingManual = stateEvent?.reasonCode === 'manual_pending' || stateEvent?.outcome === 'needs_input';
  if (!terminalOutcome && last && waitingManual) orphanReason = PUBLISH_PROCESS_REASON.manualPending;
  else if (!terminalOutcome && last && (options.now ?? Date.now()) - lastAt >= (options.orphanAfterMs ?? 10 * 60_000)) {
    orphanReason = PUBLISH_PROCESS_REASON.orphanSuspected;
  }
  if (
    !terminalOutcome &&
    sortedEvents.some((event) => event.step === 'interruption' && event.reasonCode === PUBLISH_PROCESS_REASON.tabClosed)
  ) {
    orphanReason = PUBLISH_PROCESS_REASON.tabClosed;
  }
  return {
    traceId,
    eventCount: sortedEvents.length,
    openSpans,
    orphanReason,
    terminalOutcome,
    sortedEvents,
  };
}
