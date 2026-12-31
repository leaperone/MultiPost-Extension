import { buildProcessDedupKey } from './insert-id';
import { sanitizePublishProcessEvent } from './sanitize';
import type { PublishProcessEvent } from './types';

export const PROCESS_OUTBOX_LIMITS = {
  maxQueue: 4096,
  maxSentKeys: 4096,
  flushChunk: 32,
  maxBodyBytes: 24_000,
  maxQueueBytes: 4 * 1024 * 1024,
  localTtlMs: 7 * 86400_000,
  maxRetry: 1000,
} as const;
export interface QueuedProcessEvent extends PublishProcessEvent {
  dedupKey: string;
  retryCount: number;
  queuedAt: number;
  nextAttemptAt: number;
}
export interface ProcessOutboxStorage {
  read(key: string): string | null;
  write(key: string, value: string): void;
  remove(key: string): void;
  /** Snapshot only matching keys. Each event has its own key, so acknowledgments cannot overwrite new events. */
  keys(prefix: string): string[];
  onError?: (error: unknown, where: string) => void;
}
export function processQueueKey(userId: string): string {
  return `multipost:publish-process-queue:v2:${encodeURIComponent(userId)}:`;
}
export function processSentKey(userId: string): string {
  return `multipost:publish-process-sent:v2:${encodeURIComponent(userId)}:`;
}
function eventKey(userId: string, key: string): string {
  return processQueueKey(userId) + encodeURIComponent(key);
}
function parseQueued(raw: string | null): QueuedProcessEvent | undefined {
  if (!raw) return;
  try {
    const value: unknown = JSON.parse(raw);
    if (typeof value !== 'object' || value === null || Array.isArray(value)) return;
    const { dedupKey, retryCount, queuedAt, nextAttemptAt, ...rest } = value as Record<string, unknown>;
    const event = sanitizePublishProcessEvent(rest).event;
    if (
      !event ||
      typeof dedupKey !== 'string' ||
      dedupKey !== buildProcessDedupKey(event) ||
      typeof retryCount !== 'number' ||
      !Number.isSafeInteger(retryCount) ||
      retryCount < 0 ||
      typeof queuedAt !== 'number' ||
      !Number.isFinite(queuedAt) ||
      typeof nextAttemptAt !== 'number' ||
      !Number.isFinite(nextAttemptAt)
    )
      return;
    return { ...event, dedupKey, retryCount, queuedAt, nextAttemptAt };
  } catch {
    return;
  }
}
function dropCounter(
  storage: ProcessOutboxStorage,
  userId: string,
  field: 'overflow' | 'expired',
  count: number,
): void {
  if (!count) return;
  // These are cumulative diagnostics, not part of the delivery/ack transaction.
  const key = `${processQueueKey(userId)}stats:${field}`;
  try {
    const previous = Number(storage.read(key) ?? 0);
    storage.write(key, String(Math.min(1_000_000_000, (Number.isFinite(previous) ? previous : 0) + count)));
  } catch (error) {
    /* Publishing must not depend on telemetry storage. */
    storage.onError?.(error, 'publish_process_outbox.drop_counter');
  }
}
export function processOutboxDroppedCounts(
  storage: ProcessOutboxStorage,
  userId: string,
): { overflow: number; expired: number } {
  const read = (field: string) => {
    try {
      const n = Number(storage.read(`${processQueueKey(userId)}stats:${field}`) ?? 0);
      return Number.isFinite(n) ? n : 0;
    } catch {
      return 0;
    }
  };
  return { overflow: read('overflow'), expired: read('expired') };
}
export function peekProcessQueue(
  storage: ProcessOutboxStorage,
  userId: string,
  now = Date.now(),
): QueuedProcessEvent[] {
  const queue: QueuedProcessEvent[] = [];
  let expired = 0;
  try {
    for (const key of storage.keys(processQueueKey(userId))) {
      if (key.startsWith(`${processQueueKey(userId)}stats:`)) continue;
      const item = parseQueued(storage.read(key));
      if (!item) {
        storage.remove(key);
        continue;
      }
      if (now - item.queuedAt > PROCESS_OUTBOX_LIMITS.localTtlMs) {
        storage.remove(key);
        expired++;
        continue;
      }
      queue.push(item);
    }
  } catch (error) {
    /* Storage unavailable: leave producer workflow running. */
    storage.onError?.(error, 'publish_process_outbox.peek');
  }
  dropCounter(storage, userId, 'expired', expired);
  return queue.sort((a, b) => a.queuedAt - b.queuedAt || a.sequence - b.sequence);
}
export function enqueueProcessEvents(
  storage: ProcessOutboxStorage,
  userId: string,
  events: PublishProcessEvent[],
  sentKeys: Set<string>,
  now = Date.now(),
): { queued: number; overflow: number; expired: number } {
  const before = processOutboxDroppedCounts(storage, userId).expired;
  const queue = peekProcessQueue(storage, userId, now);
  const seen = new Set(queue.map((item) => item.dedupKey));
  let bytes = queue.reduce((sum, item) => sum + new TextEncoder().encode(JSON.stringify(item)).byteLength, 0);
  let queued = 0,
    overflow = 0,
    reportedWriteError = false;
  for (const raw of events) {
    const event = sanitizePublishProcessEvent(raw).event;
    if (!event) continue;
    const dedupKey = buildProcessDedupKey(event);
    if (seen.has(dedupKey) || sentKeys.has(dedupKey)) continue;
    const item: QueuedProcessEvent = { ...event, dedupKey, retryCount: 0, queuedAt: now, nextAttemptAt: now };
    const encoded = JSON.stringify(item);
    const size = new TextEncoder().encode(encoded).byteLength;
    const limit =
      event.kind === 'terminal' || event.kind === 'diagnostic'
        ? PROCESS_OUTBOX_LIMITS.maxQueue
        : PROCESS_OUTBOX_LIMITS.maxQueue - 8;
    const byteLimit =
      event.kind === 'terminal' || event.kind === 'diagnostic'
        ? PROCESS_OUTBOX_LIMITS.maxQueueBytes
        : PROCESS_OUTBOX_LIMITS.maxQueueBytes - 16_384;
    if (queue.length >= limit || bytes + size > byteLimit) {
      overflow++;
      continue;
    }
    try {
      storage.write(eventKey(userId, dedupKey), encoded);
      queue.push(item);
      seen.add(dedupKey);
      queued++;
      bytes += size;
    } catch (error) {
      overflow++;
      if (!reportedWriteError) {
        reportedWriteError = true;
        storage.onError?.(error, 'publish_process_outbox.enqueue_write');
      }
    }
  }
  dropCounter(storage, userId, 'overflow', overflow);
  return { queued, overflow, expired: processOutboxDroppedCounts(storage, userId).expired - before };
}
export function dequeueProcessKeys(storage: ProcessOutboxStorage, userId: string, keys: Set<string>): void {
  let reported = false;
  for (const key of keys) {
    try {
      storage.remove(eventKey(userId, key));
    } catch (error) {
      /* Retry keeps stable insert IDs. */
      if (!reported) {
        reported = true;
        storage.onError?.(error, 'publish_process_outbox.dequeue');
      }
    }
  }
}
export function jitteredBackoffMs(retryCount: number): number {
  return Math.min(60_000, 500 * 2 ** Math.min(retryCount, 8)) + Math.floor(Math.random() * 400);
}
export function bumpProcessRetries(
  storage: ProcessOutboxStorage,
  userId: string,
  keys: Set<string>,
  now = Date.now(),
): void {
  let reported = false;
  for (const key of keys) {
    try {
      const storedKey = eventKey(userId, key);
      const event = parseQueued(storage.read(storedKey));
      if (!event) continue;
      const retryCount = Math.min(event.retryCount + 1, PROCESS_OUTBOX_LIMITS.maxRetry);
      storage.write(
        storedKey,
        JSON.stringify({ ...event, retryCount, nextAttemptAt: now + jitteredBackoffMs(retryCount) }),
      );
    } catch (error) {
      /* Failed persistence cannot break publishing. */
      if (!reported) {
        reported = true;
        storage.onError?.(error, 'publish_process_outbox.bump_retries');
      }
    }
  }
}
