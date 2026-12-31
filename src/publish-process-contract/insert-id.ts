import type { PublishProcessEvent } from './types';

export function buildProcessInsertId(userId: string, event: Pick<PublishProcessEvent, 'eventId' | 'traceId'>): string {
  return `publish_process:${userId}:${event.traceId}:${event.eventId}`;
}

export function buildProcessDedupKey(event: Pick<PublishProcessEvent, 'eventId' | 'traceId'>): string {
  return `${event.traceId}:${event.eventId}`;
}
