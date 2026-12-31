import {
  PUBLISH_PROCESS_KIND,
  PUBLISH_PROCESS_OUTCOME,
  PUBLISH_PROCESS_REASON,
  PUBLISH_PROCESS_STEP,
  PUBLISH_PROCESS_SURFACE,
  type ProcessOutboxStorage,
  type PublishProcessEvent,
  type PublishProcessEventInput,
  type PublishProcessOutcome,
  type PublishProcessReason,
  PublishProcessRecorder,
  type PublishProcessStep,
  type QueuedProcessEvent,
  dequeueProcessKeys,
  enqueueProcessEvents,
  peekProcessQueue,
  processSentKey,
  sanitizePublishProcessEvent,
} from "../publish-process-contract/index";

const TRACE_REGISTRY_KEY = "multipost:publish-process-traces:v1";
const ISSUER_KEY = "multipost:publish-process-issuer-by-owner:v1";
const QUEUE_PREFIX = "multipost:publish-process-queue:v2:";
const SENT_PREFIX = "multipost:publish-process-sent:v2:";
const MAX_TASK_IDS = 64;
const MAX_ACK = 256;
const MAX_EVENTS = 128;
const MAX_TRACES = 200;
const MAX_SENT = 4096;
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
const SPAN_TIMEOUT_MS = 30 * 60 * 1000;
const OWNERLESS_BUCKET_KEY = "__ownerless__";

const STEPS = new Set<string>(Object.values(PUBLISH_PROCESS_STEP));
const OUTCOMES = new Set<string>(Object.values(PUBLISH_PROCESS_OUTCOME));
const REASONS = new Set<string>(Object.values(PUBLISH_PROCESS_REASON));

export interface ExtensionProcessDisk {
  getAll(): Promise<Record<string, unknown>>;
  set(items: Record<string, string>): Promise<void>;
  remove(keys: string[]): Promise<void>;
}

export interface ExtensionBrowserIdentity {
  family: "chrome" | "chromium" | "edge" | "firefox" | "safari" | "electron" | "unknown";
  major?: number;
}

interface OpenSpan {
  spanId: string;
  step: PublishProcessStep;
  startedAt: number;
}

interface TraceRecord {
  traceId: string;
  platform: string;
  ownerId: string;
  issuerOrigin: string;
  bucketId: string;
  sequence: number;
  tabId?: number;
  requestId?: string;
  scriptHash?: string;
  updatedAt: number;
  closed?: boolean;
  confirmed?: boolean;
  openSpans: OpenSpan[];
}

interface SentEntry {
  key: string;
  at: number;
}

export interface ExtensionProcessDeps {
  disk: ExtensionProcessDisk;
  now?: () => number;
  version?: string;
  browser?: () => ExtensionBrowserIdentity;
  hash?: (source: string) => Promise<string>;
  onError?: (error: unknown, ctx: { where: string; platform?: string; extra?: Record<string, unknown> }) => void;
}

export interface PageSpanMessage {
  kind?: string;
  step?: string;
  spanId?: string;
  startedAt?: number;
  endedAt?: number;
  durationMs?: number;
  outcome?: string;
  reasonCode?: string;
  platform?: string;
}

export function detectBrowser(
  userAgent: string,
  brands?: Array<{ brand: string; version: string }>,
): ExtensionBrowserIdentity {
  const list = brands ?? [];
  const edgeBrand = list.find((item) => /edge/i.test(item.brand));
  const chromeBrand = list.find((item) => /chrome/i.test(item.brand) && !/chromium/i.test(item.brand));
  const majorOf = (version: string | undefined): number | undefined => {
    const major = Number.parseInt(version ?? "", 10);
    return Number.isInteger(major) && major >= 0 && major <= 1000 ? major : undefined;
  };
  if (edgeBrand) return { family: "edge", major: majorOf(edgeBrand.version) };
  if (chromeBrand) return { family: "chrome", major: majorOf(chromeBrand.version) };
  const edge = /Edg\/(\d+)/u.exec(userAgent);
  if (edge) return { family: "edge", major: majorOf(edge[1]) };
  if (!/Edg\//u.test(userAgent)) {
    const chrome = /Chrome\/(\d+)/u.exec(userAgent);
    if (chrome) return { family: "chrome", major: majorOf(chrome[1]) };
  }
  return { family: "unknown" };
}

export function buildOutboxBucketId(ownerId: string, issuerOrigin: string): string {
  const encoded = btoa(issuerOrigin).replace(/\+/gu, "-").replace(/\//gu, "_").replace(/=+$/u, "");
  return `${ownerId}:${encoded}`;
}

export function traditionalHandoffResponse(extensionId: string, processTraceIds?: Record<string, string>) {
  const taskIds = [...new Set(Object.values(processTraceIds ?? {}))];
  return { status: "received" as const, extensionId, taskIds, processTraceIds: taskIds };
}

function sentIndexKey(bucketId: string): string {
  return `${processSentKey(bucketId)}index`;
}

function stripQueueMeta(item: QueuedProcessEvent): PublishProcessEvent {
  const { dedupKey: _dedup, retryCount: _retry, queuedAt: _queued, nextAttemptAt: _next, ...event } = item;
  return event;
}

async function sha256Hex(source: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(source));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function createExtensionProcessRuntime(deps: ExtensionProcessDeps) {
  const now = deps.now ?? (() => Date.now());
  const version = deps.version ?? "unknown";
  const browser = deps.browser ?? ((): ExtensionBrowserIdentity => ({ family: "unknown" }));
  const hash = deps.hash ?? sha256Hex;
  const cache = new Map<string, string>();
  const dirty = new Map<string, string | null>();
  const traces = new Map<string, TraceRecord>();
  const issuers = new Map<string, string>();
  const sent = new Map<string, SentEntry[]>();
  let hydrated = false;
  let gate = Promise.resolve();

  const storage: ProcessOutboxStorage = {
    read(key) {
      return cache.has(key) ? (cache.get(key) ?? null) : null;
    },
    write(key, value) {
      cache.set(key, value);
      dirty.set(key, value);
    },
    remove(key) {
      cache.delete(key);
      dirty.set(key, null);
    },
    keys(prefix) {
      return [...cache.keys()].filter((key) => key.startsWith(prefix));
    },
    onError(error, where) {
      deps.onError?.(error, { where });
    },
  };

  function rememberString(key: string, value: unknown): void {
    if (typeof value === "string" && !cache.has(key) && !dirty.has(key)) cache.set(key, value);
  }

  function loadRegistry(): void {
    const raw = cache.get(TRACE_REGISTRY_KEY);
    if (!raw) return;
    try {
      const parsed = JSON.parse(raw) as TraceRecord[];
      for (const item of parsed) {
        if (!item?.traceId || traces.has(item.traceId)) continue;
        traces.set(item.traceId, { ...item, openSpans: item.openSpans ?? [] });
      }
    } catch (error) {
      /* Corrupt registry must not block publishing. */
      deps.onError?.(error, { where: "publish_process_core.load_registry" });
    }
    const issuerRaw = cache.get(ISSUER_KEY);
    if (!issuerRaw) return;
    try {
      const parsed = JSON.parse(issuerRaw) as Record<string, string>;
      for (const [ownerId, origin] of Object.entries(parsed)) {
        if (!issuers.has(ownerId) && typeof origin === "string") issuers.set(ownerId, origin);
      }
    } catch (error) {
      deps.onError?.(error, { where: "publish_process_core.load_issuers" });
    }
  }

  async function hydrate(): Promise<void> {
    if (hydrated) return;
    try {
      const all = await deps.disk.getAll();
      for (const [key, value] of Object.entries(all)) {
        if (
          key.startsWith(QUEUE_PREFIX) ||
          key.startsWith(SENT_PREFIX) ||
          key === TRACE_REGISTRY_KEY ||
          key === ISSUER_KEY
        ) {
          rememberString(key, value);
        }
      }
    } catch (error) {
      /* Storage read failure leaves the in-memory queue usable. */
      deps.onError?.(error, { where: "publish_process_core.hydrate" });
    }
    loadRegistry();
    const cutoff = now() - WEEK_MS;
    for (const [traceId, trace] of traces) {
      if (trace.updatedAt && trace.updatedAt < cutoff) traces.delete(traceId);
    }
    hydrated = true;
    persistTraces();
  }

  function persistTraces(): void {
    const live = [...traces.values()].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, MAX_TRACES);
    traces.clear();
    for (const trace of live) traces.set(trace.traceId, trace);
    storage.write(TRACE_REGISTRY_KEY, JSON.stringify(live));
    storage.write(ISSUER_KEY, JSON.stringify(Object.fromEntries(issuers)));
  }

  function sentEntries(bucketId: string): SentEntry[] {
    const cached = sent.get(bucketId);
    if (cached) return cached;
    const raw = storage.read(sentIndexKey(bucketId));
    let entries: SentEntry[] = [];
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as Array<SentEntry | string>;
        entries = parsed
          .map((item) => (typeof item === "string" ? { key: item, at: now() } : item))
          .filter((item) => item && typeof item.key === "string" && typeof item.at === "number");
      } catch (error) {
        deps.onError?.(error, { where: "publish_process_core.sent_entries" });
        entries = [];
      }
    }
    const fresh = entries.filter((item) => now() - item.at < WEEK_MS).slice(-MAX_SENT);
    sent.set(bucketId, fresh);
    return fresh;
  }

  function sentKeySet(bucketId: string): Set<string> {
    return new Set(sentEntries(bucketId).map((item) => item.key));
  }

  function producerFor(trace: TraceRecord): PublishProcessEvent["producer"] {
    const identity = browser();
    const producer: PublishProcessEvent["producer"] = {
      surface: PUBLISH_PROCESS_SURFACE.extension,
      version,
      browserFamily: identity.family,
    };
    if (identity.major !== undefined) producer.browserMajor = identity.major;
    if (trace.scriptHash) producer.scriptHash = trace.scriptHash;
    return producer;
  }

  function emit(
    trace: TraceRecord,
    input: Omit<PublishProcessEventInput, "producer" | "mode">,
  ): PublishProcessEvent | null {
    try {
      const recorder = new PublishProcessRecorder(trace.traceId, trace.requestId);
      let current = 0;
      while (current < trace.sequence) current = recorder.nextSequence();
      const event = recorder.emit({
        ...input,
        mode: "traditional",
        producer: producerFor(trace),
        platform: input.platform ?? trace.platform,
      });
      const clean = sanitizePublishProcessEvent(event).event;
      if (!clean) return null;
      trace.sequence = clean.sequence;
      trace.updatedAt = now();
      enqueueProcessEvents(storage, trace.bucketId, [clean], sentKeySet(trace.bucketId), now());
      persistTraces();
      return clean;
    } catch (error) {
      deps.onError?.(error, { where: "publish_process_core.emit", platform: trace.platform });
      return null;
    }
  }

  function closeSpan(
    trace: TraceRecord,
    span: OpenSpan,
    outcome: PublishProcessOutcome,
    reasonCode?: PublishProcessReason,
  ): void {
    trace.openSpans = trace.openSpans.filter((item) => item.spanId !== span.spanId);
    const endedAt = Math.max(span.startedAt, now());
    emit(trace, {
      kind: PUBLISH_PROCESS_KIND.spanEnd,
      step: span.step,
      spanId: span.spanId,
      startedAt: span.startedAt,
      endedAt,
      durationMs: endedAt - span.startedAt,
      outcome,
      reasonCode,
      platform: trace.platform,
    });
  }

  function finishInjector(
    trace: TraceRecord,
    outcome: "unknown" | "failed" | "interrupted" | "timed_out",
    reasonCode?: PublishProcessReason,
  ): void {
    if (trace.closed) return;
    const injector = trace.openSpans.find((span) => span.step === PUBLISH_PROCESS_STEP.injectorRun);
    for (const span of [...trace.openSpans]) {
      if (span === injector) continue;
      closeSpan(trace, span, PUBLISH_PROCESS_OUTCOME.unknown);
    }
    if (injector) {
      const mapped =
        outcome === "timed_out"
          ? PUBLISH_PROCESS_OUTCOME.timedOut
          : outcome === "interrupted"
            ? PUBLISH_PROCESS_OUTCOME.interrupted
            : outcome === "failed"
              ? PUBLISH_PROCESS_OUTCOME.failed
              : PUBLISH_PROCESS_OUTCOME.unknown;
      closeSpan(trace, injector, mapped, reasonCode);
    }
    const terminalOutcome =
      outcome === "failed"
        ? PUBLISH_PROCESS_OUTCOME.failed
        : outcome === "interrupted"
          ? PUBLISH_PROCESS_OUTCOME.interrupted
          : outcome === "timed_out"
            ? PUBLISH_PROCESS_OUTCOME.timedOut
            : PUBLISH_PROCESS_OUTCOME.unknown;
    emit(trace, {
      kind: PUBLISH_PROCESS_KIND.terminal,
      step: outcome === "interrupted" ? PUBLISH_PROCESS_STEP.interruption : PUBLISH_PROCESS_STEP.injectorRun,
      outcome: terminalOutcome,
      reasonCode,
      platform: trace.platform,
    });
    trace.closed = true;
    persistTraces();
  }

  async function commit(): Promise<void> {
    while (dirty.size > 0) {
      const snapshot = new Map(dirty);
      dirty.clear();
      const writes: Record<string, string> = {};
      const removes: string[] = [];
      for (const [key, value] of snapshot) {
        if (value === null) removes.push(key);
        else writes[key] = value;
      }
      try {
        if (Object.keys(writes).length > 0) await deps.disk.set(writes);
        if (removes.length > 0) await deps.disk.remove(removes);
      } catch (error) {
        deps.onError?.(error, { where: "publish_process_core.commit" });
        for (const [key, value] of snapshot) {
          if (!dirty.has(key)) dirty.set(key, value);
        }
        return;
      }
    }
  }

  function enqueueFlush(): Promise<void> {
    const job = gate.then(async () => {
      await hydrate();
      await commit();
    });
    gate = job.then(
      () => undefined,
      () => undefined,
    );
    return job.catch(() => undefined);
  }

  function ensureTrace(input: {
    traceId: string;
    platform: string;
    ownerId?: string;
    issuerOrigin: string;
    requestId?: string;
  }): TraceRecord | null {
    const ownerId = input.ownerId ?? "";
    if (!input.traceId || !input.issuerOrigin) return null;
    // Buckets include origin; one user may use more than one trusted application origin.
    if (ownerId) issuers.set(ownerId, input.issuerOrigin);
    const current = traces.get(input.traceId);
    if (current) return current;
    const requestId =
      input.requestId && /^[A-Za-z0-9_.:-]{1,160}$/u.test(input.requestId) ? input.requestId : undefined;
    const trace: TraceRecord = {
      traceId: input.traceId,
      platform: input.platform,
      ownerId,
      issuerOrigin: input.issuerOrigin,
      bucketId: buildOutboxBucketId(ownerId || OWNERLESS_BUCKET_KEY, input.issuerOrigin),
      sequence: 0,
      requestId,
      updatedAt: now(),
      openSpans: [],
    };
    traces.set(input.traceId, trace);
    persistTraces();
    return trace;
  }

  return {
    storage,
    ensureTrace,
    async flush(): Promise<void> {
      await enqueueFlush();
    },
    registerTraces(
      platforms: string[],
      ownerId: string | undefined,
      issuerOrigin: string,
      requestId?: string,
      metadata?: PublishProcessEvent["metadata"],
    ): Record<string, string> {
      const ids: Record<string, string> = {};
      try {
        for (const platform of platforms) {
          const traceId = crypto.randomUUID();
          const trace = ensureTrace({ traceId, platform, ownerId, issuerOrigin, requestId });
          if (!trace) continue;
          const startedAt = now();
          const started = emit(trace, {
            kind: PUBLISH_PROCESS_KIND.spanStart,
            step: PUBLISH_PROCESS_STEP.traceCreated,
            spanId: "trace-root",
            startedAt,
            outcome: PUBLISH_PROCESS_OUTCOME.started,
            metadata,
            platform,
          });
          if (!started && metadata) {
            emit(trace, {
              kind: PUBLISH_PROCESS_KIND.spanStart,
              step: PUBLISH_PROCESS_STEP.traceCreated,
              spanId: "trace-root",
              startedAt,
              outcome: PUBLISH_PROCESS_OUTCOME.started,
              platform,
            });
          }
          emit(trace, {
            kind: PUBLISH_PROCESS_KIND.spanEnd,
            step: PUBLISH_PROCESS_STEP.traceCreated,
            spanId: "trace-root",
            startedAt,
            endedAt: startedAt,
            durationMs: 0,
            outcome: PUBLISH_PROCESS_OUTCOME.succeeded,
            platform,
          });
          ids[platform] = traceId;
        }
      } catch (error) {
        /* Tracing never blocks the publish handoff. */
        deps.onError?.(error, { where: "publish_process_core.register_traces" });
      }
      void enqueueFlush();
      return ids;
    },
    forkClosedTrace(traceId: string, metadata?: PublishProcessEvent["metadata"]): string {
      const old = traces.get(traceId);
      if (!old || !old.closed) return traceId;
      const id = crypto.randomUUID();
      const next = ensureTrace({
        traceId: id,
        platform: old.platform,
        ownerId: old.ownerId,
        issuerOrigin: old.issuerOrigin,
        requestId: old.requestId,
      });
      if (next) {
        const stamp = now();
        emit(next, {
          kind: "span_start",
          step: "trace_created",
          spanId: "trace-root",
          startedAt: stamp,
          outcome: "started",
          metadata,
        });
        emit(next, {
          kind: "span_end",
          step: "trace_created",
          spanId: "trace-root",
          startedAt: stamp,
          endedAt: stamp,
          durationMs: 0,
          outcome: "succeeded",
          metadata,
        });
      }
      void enqueueFlush();
      return next ? id : traceId;
    },
    bindTab(traceId: string, tabId: number): void {
      const trace = traces.get(traceId);
      if (!trace) return;
      trace.tabId = tabId;
      trace.updatedAt = now();
      persistTraces();
    },
    async noteScript(traceId: string, source: string): Promise<void> {
      const trace = traces.get(traceId);
      if (!trace) return;
      try {
        trace.scriptHash = await hash(source);
        persistTraces();
      } catch (error) {
        /* Hash failure still allows the injector to run. */
        deps.onError?.(error, { where: "publish_process_core.note_script", platform: trace.platform });
      }
    },
    startInjector(traceId: string): void {
      const trace = traces.get(traceId);
      if (!trace || trace.openSpans.some((span) => span.step === PUBLISH_PROCESS_STEP.injectorRun)) return;
      const spanId = "injector_run";
      const startedAt = now();
      trace.openSpans.push({ spanId, step: PUBLISH_PROCESS_STEP.injectorRun, startedAt });
      emit(trace, {
        kind: PUBLISH_PROCESS_KIND.spanStart,
        step: PUBLISH_PROCESS_STEP.injectorRun,
        spanId,
        startedAt,
        outcome: PUBLISH_PROCESS_OUTCOME.started,
        platform: trace.platform,
      });
      void enqueueFlush();
    },
    endInjector(
      traceId: string,
      outcome: "unknown" | "failed" | "interrupted" | "timed_out",
      reasonCode?: PublishProcessReason,
    ): void {
      const trace = traces.get(traceId);
      if (!trace) return;
      try {
        finishInjector(trace, outcome, reasonCode);
      } catch (error) {
        deps.onError?.(error, { where: "publish_process_core.end_injector", platform: trace.platform });
      }
      void enqueueFlush();
    },
    async finishTabInjector(
      tabId: number,
      outcome: "unknown" | "failed",
      reasonCode?: PublishProcessReason,
    ): Promise<boolean> {
      await enqueueFlush();
      let target: TraceRecord | undefined;
      for (const trace of traces.values()) {
        if (trace.tabId !== tabId || trace.closed) continue;
        if (!target || trace.updatedAt >= target.updatedAt) target = trace;
      }
      if (!target) return false;
      try {
        finishInjector(
          target,
          outcome,
          reasonCode ?? (outcome === "failed" ? PUBLISH_PROCESS_REASON.executionFailed : undefined),
        );
      } catch (error) {
        deps.onError?.(error, { where: "publish_process_core.finish_tab_injector", platform: target.platform });
        return false;
      }
      await enqueueFlush();
      return true;
    },
    noteDispatch(
      traceIds: string[],
      state: "waiting" | "started" | "abandoned" | "failed",
      metadata?: PublishProcessEvent["metadata"],
    ): void {
      for (const id of traceIds) {
        const trace = traces.get(id);
        if (!trace || trace.confirmed) continue;
        if (state === "waiting" || state === "started")
          emit(trace, {
            kind: "diagnostic",
            step: state === "waiting" ? "task_handoff" : "page_open",
            outcome: state === "waiting" ? "needs_input" : "started",
            reasonCode: state === "waiting" ? "manual_pending" : "none",
            metadata,
          });
        else if (!trace.tabId && !trace.closed) {
          emit(trace, {
            kind: "terminal",
            step: "result_report",
            outcome: state === "abandoned" ? "abandoned" : "failed",
            reasonCode: state === "abandoned" ? "user_stopped" : "execution_failed",
          });
          trace.closed = true;
        }
      }
      persistTraces();
      void enqueueFlush();
    },
    recordObservation(
      traceId: string,
      observation: {
        verified: boolean;
        platformPostId?: string;
        postUrl?: string;
        observedAt: number;
        durationMs: number;
      },
    ): void {
      const trace = traces.get(traceId);
      if (!trace || trace.confirmed) return;
      const startedAt = Math.max(0, observation.observedAt - observation.durationMs);
      const spanId = `verify-${trace.sequence + 1}`;
      emit(trace, { kind: "span_start", step: "verify", spanId, startedAt, outcome: "started" });
      emit(trace, {
        kind: "span_end",
        step: "verify",
        spanId,
        startedAt,
        endedAt: observation.observedAt,
        durationMs: observation.durationMs,
        outcome: observation.verified ? "succeeded" : "unknown",
        reasonCode: observation.verified ? "none" : "manual_pending",
      });
      emit(trace, {
        kind: "terminal",
        step: "result_report",
        outcome: observation.verified ? "succeeded" : "unknown",
        reasonCode: observation.verified ? "none" : "manual_pending",
        result: {
          ...(observation.platformPostId ? { platformPostId: observation.platformPostId } : {}),
          ...(observation.postUrl ? { postUrl: observation.postUrl } : {}),
        },
      });
      trace.confirmed = observation.verified;
      trace.closed = observation.verified;
      persistTraces();
      void enqueueFlush();
    },
    acceptPageEvent(traceId: string, tabId: number | undefined, message: PageSpanMessage): boolean {
      const trace = traces.get(traceId);
      if (!trace || tabId === undefined || trace.tabId !== tabId) return false;
      if (message.kind !== "span_start" && message.kind !== "span_end") return false;
      if (!message.step || !STEPS.has(message.step) || !message.spanId) return false;
      const step = message.step as PublishProcessStep;
      try {
        if (message.kind === "span_start") {
          const startedAt = typeof message.startedAt === "number" ? message.startedAt : now();
          trace.openSpans = trace.openSpans.filter((span) => span.spanId !== message.spanId);
          trace.openSpans.push({ spanId: message.spanId, step, startedAt });
          emit(trace, {
            kind: PUBLISH_PROCESS_KIND.spanStart,
            step,
            spanId: message.spanId,
            startedAt,
            outcome: PUBLISH_PROCESS_OUTCOME.started,
          });
        } else {
          const open = trace.openSpans.find((span) => span.spanId === message.spanId);
          const startedAt = typeof message.startedAt === "number" ? message.startedAt : (open?.startedAt ?? now());
          const endedAt = Math.max(startedAt, typeof message.endedAt === "number" ? message.endedAt : now());
          const durationMs =
            typeof message.durationMs === "number" && message.durationMs >= 0
              ? Math.round(message.durationMs)
              : endedAt - startedAt;
          const outcome =
            message.outcome && OUTCOMES.has(message.outcome) && message.outcome !== "started"
              ? (message.outcome as PublishProcessOutcome)
              : PUBLISH_PROCESS_OUTCOME.unknown;
          trace.openSpans = trace.openSpans.filter((span) => span.spanId !== message.spanId);
          // Injector checkpoints may explain an outcome; only schema reason codes pass through.
          const reasonCode =
            message.reasonCode && REASONS.has(message.reasonCode)
              ? (message.reasonCode as PublishProcessReason)
              : undefined;
          emit(trace, {
            kind: PUBLISH_PROCESS_KIND.spanEnd,
            step,
            spanId: message.spanId,
            startedAt,
            endedAt,
            durationMs,
            outcome,
            ...(reasonCode ? { reasonCode } : {}),
          });
          if (step === PUBLISH_PROCESS_STEP.injectorRun) {
            finishInjector(trace, outcome === "failed" ? "failed" : "unknown");
          }
        }
      } catch (error) {
        deps.onError?.(error, { where: "publish_process_core.accept_page_event", platform: trace.platform });
        return false;
      }
      void enqueueFlush();
      return true;
    },
    noteTabRemoved(tabId: number): Promise<void> {
      return (async () => {
        try {
          await enqueueFlush();
          for (const trace of traces.values()) {
            if (trace.tabId !== tabId) continue;
            finishInjector(trace, "interrupted", PUBLISH_PROCESS_REASON.tabClosed);
          }
          await enqueueFlush();
        } catch (error) {
          /* A closed tab must not surface as a publish failure. */
          deps.onError?.(error, { where: "publish_process_core.note_tab_removed" });
        }
      })();
    },
    async settle(openTabIds?: Set<number>): Promise<void> {
      await enqueueFlush();
      const current = now();
      for (const trace of traces.values()) {
        const injector = trace.openSpans.find((span) => span.step === PUBLISH_PROCESS_STEP.injectorRun);
        if (!injector || trace.closed) continue;
        const tabGone = trace.tabId !== undefined && openTabIds !== undefined && !openTabIds.has(trace.tabId);
        if (tabGone) finishInjector(trace, "interrupted", PUBLISH_PROCESS_REASON.tabClosed);
        else if (current - injector.startedAt >= SPAN_TIMEOUT_MS) {
          finishInjector(trace, "timed_out", PUBLISH_PROCESS_REASON.staleTimeout);
        }
      }
      await enqueueFlush();
    },
    /** Owner/issuer pairs that may hold queued events, for direct background upload. */
    listOwners(): Array<{ ownerId: string; origin: string }> {
      const pairs = new Map<string, { ownerId: string; origin: string }>();
      for (const [ownerId, origin] of issuers)
        if (ownerId && origin) pairs.set(`${ownerId}\n${origin}`, { ownerId, origin });
      for (const trace of traces.values()) {
        if (trace.issuerOrigin)
          pairs.set(`${trace.ownerId}\n${trace.issuerOrigin}`, { ownerId: trace.ownerId, origin: trace.issuerOrigin });
      }
      return [...pairs.values()];
    },
    async poll(input: {
      ownerId?: string;
      origin?: string;
      allowOwnerless?: boolean;
      taskIds?: string[];
      ackEventIds?: string[];
    }): Promise<{ events: PublishProcessEvent[]; code?: string }> {
      await enqueueFlush();
      const ownerId = input.ownerId ?? "";
      const origin = input.origin ?? "";
      let bucketId: string;
      if (input.allowOwnerless && !ownerId) {
        if (!origin) return { events: [], code: "owner_mismatch" };
        bucketId = buildOutboxBucketId(OWNERLESS_BUCKET_KEY, origin);
      } else {
        const bound = [...traces.values()].some((trace) => trace.ownerId === ownerId && trace.issuerOrigin === origin)
          ? origin
          : issuers.get(ownerId);
        if (!ownerId || !bound || bound !== origin) return { events: [], code: "owner_mismatch" };
        bucketId = buildOutboxBucketId(ownerId, bound);
      }
      const taskIds = (input.taskIds ?? []).filter((id) => typeof id === "string").slice(0, MAX_TASK_IDS);

      const allowed = taskIds.length ? new Set(taskIds) : undefined;
      const ack = (input.ackEventIds ?? []).filter((id) => typeof id === "string").slice(0, MAX_ACK);
      if (ack.length > 0) {
        const keys = new Set<string>();
        for (const item of peekProcessQueue(storage, bucketId, now())) {
          if (ack.includes(item.eventId) && (!allowed || allowed.has(item.traceId))) keys.add(item.dedupKey);
        }
        if (keys.size > 0) {
          dequeueProcessKeys(storage, bucketId, keys);
          const entries = sentEntries(bucketId);
          for (const key of keys) entries.push({ key, at: now() });
          const fresh = entries.filter((item) => now() - item.at < WEEK_MS).slice(-MAX_SENT);
          sent.set(bucketId, fresh);
          storage.write(sentIndexKey(bucketId), JSON.stringify(fresh));
          await enqueueFlush();
        }
      }
      const events = peekProcessQueue(storage, bucketId, now())
        .filter((item) => !allowed || allowed.has(item.traceId))
        .slice(0, MAX_EVENTS)
        .map(stripQueueMeta);
      return { events };
    },
    record(traceId: string, input: Omit<PublishProcessEventInput, "producer" | "mode">): PublishProcessEvent | null {
      const trace = traces.get(traceId);
      if (!trace) return null;
      const event = emit(trace, input);
      void enqueueFlush();
      return event;
    },
  };
}

export type ExtensionProcessRuntime = ReturnType<typeof createExtensionProcessRuntime>;

export const DEFAULT_EXTENSION_UPLOAD_ORIGIN = "https://multipost.app";
export const ALLOWED_PUBLISH_UPLOAD_ORIGINS = new Set<string>([DEFAULT_EXTENSION_UPLOAD_ORIGIN]);

export interface PublishTelemetryScope {
  ownerId: string | undefined;
  issuerOrigin: string;
  requestId: string | undefined;
}

export function resolvePublishTelemetryScope(
  input: {
    telemetry?: { ownerId?: string; requestId?: string };
    issuerOrigin?: string;
  },
  extensionId = (globalThis as { chrome?: { runtime?: { id?: string } } }).chrome?.runtime?.id,
): PublishTelemetryScope | null {
  const ownerId = input.telemetry?.ownerId?.trim() || undefined;
  const issuerOrigin = input.issuerOrigin?.trim() || undefined;
  if (ownerId) {
    if (!issuerOrigin) return null;
    return {
      ownerId,
      issuerOrigin,
      requestId: input.telemetry?.requestId,
    };
  }
  const isOwnExtensionPage =
    !issuerOrigin || (Boolean(extensionId) && issuerOrigin === `chrome-extension://${extensionId}`);
  const isAllowedSite = Boolean(issuerOrigin && ALLOWED_PUBLISH_UPLOAD_ORIGINS.has(issuerOrigin));
  if (!isOwnExtensionPage && !isAllowedSite) return null;
  return {
    ownerId: undefined,
    issuerOrigin: isAllowedSite && issuerOrigin ? issuerOrigin : DEFAULT_EXTENSION_UPLOAD_ORIGIN,
    // Never carry a third-party-supplied requestId into an ownerless trace.
    requestId: undefined,
  };
}
