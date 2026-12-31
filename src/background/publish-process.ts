import { reportError } from "../observability/error-reporter";
import {
  PROCESS_OUTBOX_LIMITS,
  PUBLISH_PROCESS_REASON,
  type PublishProcessReason,
  buildContentMetadata,
} from "../publish-process-contract/index";

import {
  ALLOWED_PUBLISH_UPLOAD_ORIGINS,
  type PageSpanMessage,
  buildOutboxBucketId,
  createExtensionProcessRuntime,
  detectBrowser,
  traditionalHandoffResponse,
} from "./publish-process-core";
import { installPublishProcessProbes, restorePublishProcessProbes } from "./stage-probes.js";

export { buildOutboxBucketId, traditionalHandoffResponse };

const chromeDisk = {
  async getAll(): Promise<Record<string, unknown>> {
    return (await chrome.storage.local.get(null)) as unknown as Record<string, unknown>;
  },
  async set(items: Record<string, string>): Promise<void> {
    await chrome.storage.local.set(items);
  },
  async remove(keys: string[]): Promise<void> {
    await chrome.storage.local.remove(keys);
  },
};

function browserIdentity() {
  const uaData = (navigator as Navigator & { userAgentData?: { brands?: Array<{ brand: string; version: string }> } })
    .userAgentData;
  return detectBrowser(navigator.userAgent, uaData?.brands);
}

const runtime = createExtensionProcessRuntime({
  disk: chromeDisk,
  version: chrome.runtime.getManifest().version,
  browser: browserIdentity,
  onError: reportError,
});

function isExpectedTabClosedError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /No tab with id|Tab was closed|The tab was closed|Frame with ID .* was removed/i.test(message);
}

export function registerTraditionalTraces(
  platforms: string[],
  ownerId: string | undefined,
  issuerOrigin: string,
  requestId?: string,
  draft?: Parameters<typeof buildContentMetadata>[0],
): Record<string, string> {
  const metadata = draft ? buildContentMetadata(draft) : undefined;
  return runtime.registerTraces(platforms, ownerId, issuerOrigin, requestId, metadata);
}

export function flushPublishProcessWrites(): Promise<void> {
  return runtime.flush();
}

export interface TraditionalObservationInput {
  traceId: string;
  tabId: number;
  expectedOrigin: string;
  title: string;
  text: string;
  mediaCount: number;
}
let publicationObserver: ((input: TraditionalObservationInput) => Promise<void>) | undefined;
export function registerTraditionalPublicationObserver(
  start: (input: TraditionalObservationInput) => Promise<void>,
): void {
  publicationObserver = start;
}
export async function reportTraditionalPublicationObservation(
  traceId: string,
  result: Parameters<typeof runtime.recordObservation>[1],
): Promise<void> {
  await runtime.flush();
  runtime.recordObservation(traceId, result);
  await runtime.flush();
}

export async function prepareInjector(
  traceId: string,
  tabId: number,
  source: string,
  data?: import("../sync/common").SyncData,
): Promise<string> {
  try {
    await runtime.flush();
    traceId = runtime.forkClosedTrace(traceId, data ? buildContentMetadata(data.data) : undefined);
    runtime.bindTab(traceId, tabId);
    await runtime.noteScript(traceId, source);
    runtime.startInjector(traceId);
    if (publicationObserver && data) {
      const tab = await chrome.tabs.get(tabId);
      const draft = data.data;
      const title = "title" in draft && typeof draft.title === "string" ? draft.title : "";
      const text =
        "content" in draft && typeof draft.content === "string"
          ? draft.content
          : "description" in draft && typeof draft.description === "string"
            ? draft.description
            : "";
      const mediaCount =
        ("images" in draft && Array.isArray(draft.images) ? draft.images.length : 0) +
        ("videos" in draft && Array.isArray(draft.videos) ? draft.videos.length : 0) +
        ("video" in draft && draft.video ? 1 : 0) +
        ("audio" in draft && draft.audio ? 1 : 0);
      if (tab.url)
        await publicationObserver({ traceId, tabId, expectedOrigin: new URL(tab.url).origin, title, text, mediaCount });
    }

    await chrome.scripting.executeScript({
      target: { tabId },
      func: installPublishProcessProbes,
      args: [{ mode: "extension", traceId, platform: undefined }],
    });
    await runtime.flush();
  } catch (error) {
    /* Probe installation must not stop the publisher. */
    if (!isExpectedTabClosedError(error)) {
      reportError(error, { where: "publish_process.prepare_injector" });
    }
  }
  return traceId;
}

export function finishInjector(
  traceId: string,
  outcome: "unknown" | "failed",
  reasonCode?: PublishProcessReason,
): void {
  try {
    runtime.endInjector(traceId, outcome, reasonCode ?? (outcome === "failed" ? "execution_failed" : undefined));
  } catch (error) {
    reportError(error, { where: "publish_process.finish_injector" });
  }
  // Late page checkpoints arrive a moment after the injector settles; upload shortly after.
  setTimeout(() => void uploadPublishProcessEvents(), 3000);
}

// Direct upload: events no longer wait for an open MultiPost dashboard to poll them.
const UPLOAD_ORIGINS = ALLOWED_PUBLISH_UPLOAD_ORIGINS;
const UPLOAD_ALARM = "multipost-publish-process-upload";
const UPLOAD_BACKOFF_STORAGE_KEY = "multipost:publish-process:upload-backoff";
const uploadBackoffUntil = new Map<string, number>();
let uploading = false;

async function readPersistedBackoff(now: number): Promise<void> {
  try {
    const raw = (await chrome.storage?.local?.get(UPLOAD_BACKOFF_STORAGE_KEY)) as Record<string, unknown> | undefined;
    const saved = raw?.[UPLOAD_BACKOFF_STORAGE_KEY];
    if (!saved || typeof saved !== "object" || Array.isArray(saved)) return;
    for (const [key, until] of Object.entries(saved as Record<string, unknown>)) {
      if (typeof until === "number" && Number.isFinite(until) && until > now) {
        const current = uploadBackoffUntil.get(key) ?? 0;
        if (until > current) uploadBackoffUntil.set(key, until);
      }
    }
  } catch {
    /* Storage read failure falls back to in-memory backoff. */
  }
}

async function persistUploadBackoff(key: string, until: number, now: number): Promise<void> {
  uploadBackoffUntil.set(key, until);
  const active: Record<string, number> = {};
  for (const [entryKey, entryUntil] of uploadBackoffUntil.entries()) {
    if (entryUntil > now) active[entryKey] = entryUntil;
    else uploadBackoffUntil.delete(entryKey);
  }
  try {
    await chrome.storage?.local?.set({ [UPLOAD_BACKOFF_STORAGE_KEY]: active });
  } catch {
    /* Storage write failure keeps in-memory backoff. */
  }
}

export async function uploadPublishProcessEvents(): Promise<void> {
  if (uploading) return;
  uploading = true;
  try {
    await runtime.flush();
    await readPersistedBackoff(Date.now());
    for (const { ownerId, origin } of runtime.listOwners()) {
      // Never send process events anywhere but the MultiPost site that issued them.
      if (!UPLOAD_ORIGINS.has(origin)) continue;
      const isOwnerless = !ownerId;
      const key = `${ownerId}\n${origin}`;
      if ((uploadBackoffUntil.get(key) ?? 0) > Date.now()) continue;
      for (let round = 0; round < 8; round++) {
        const { events } = await runtime.poll({ ownerId, origin, allowOwnerless: isOwnerless, taskIds: [] });
        const batch: typeof events = [];
        for (const event of events.slice(0, PROCESS_OUTBOX_LIMITS.flushChunk)) {
          const size = new TextEncoder().encode(JSON.stringify({ processEvents: [...batch, event] })).byteLength;
          if (size > PROCESS_OUTBOX_LIMITS.maxBodyBytes) break;
          batch.push(event);
        }
        if (batch.length === 0) break;
        let accepted: string[] = [];
        try {
          const headers: Record<string, string> = { "Content-Type": "application/json" };
          if (!isOwnerless) headers["X-MultiPost-Receipt-User"] = ownerId;
          const response = await fetch(`${origin}/api/agent/publish-result`, {
            method: "POST",
            credentials: "include",
            headers,
            body: JSON.stringify({ processEvents: batch }),
            signal: AbortSignal.timeout(15_000),
          });
          if (response.status === 401 || response.status === 403) {
            // Signed out or a different account is signed in: keep events for the dashboard path.
            const now = Date.now();
            await persistUploadBackoff(key, now + 30 * 60_000, now);
            break;
          }
          const body = (await response.json().catch(() => null)) as { ok?: boolean; acceptedEventIds?: unknown } | null;
          if (response.ok && body?.ok === true && Array.isArray(body.acceptedEventIds))
            accepted = body.acceptedEventIds.filter((id): id is string => typeof id === "string");
        } catch {
          /* Network failure: retry on the next alarm. */
        }
        if (accepted.length === 0) {
          const now = Date.now();
          await persistUploadBackoff(key, now + 5 * 60_000, now);
          break;
        }
        await runtime.poll({ ownerId, origin, allowOwnerless: isOwnerless, taskIds: [], ackEventIds: accepted });
      }
    }
  } catch (error) {
    /* Upload must never affect publishing. */
    reportError(error, { where: "publish_process.upload" });
  } finally {
    uploading = false;
  }
}

export function startPublishProcessUpload(): void {
  try {
    chrome.alarms?.create(UPLOAD_ALARM, { periodInMinutes: 1 });
    chrome.alarms?.onAlarm.addListener((alarm) => {
      if (alarm.name === UPLOAD_ALARM) {
        void settleOpenTraces().then(() => uploadPublishProcessEvents());
      }
    });
  } catch (error) {
    /* alarms unavailable: fall back to injector-completion triggers. */
    reportError(error, { where: "publish_process.start_upload" });
  }
  void uploadPublishProcessEvents();
}

export async function restoreInjectorProbes(tabId: number): Promise<void> {
  try {
    await chrome.scripting.executeScript({
      target: { tabId },
      func: restorePublishProcessProbes,
    });
  } catch {
    /* The tab may already be gone. */
  }
}

export function noteExtensionTabRemoved(tabId: number): void {
  runtime.noteTabRemoved(tabId);
}

export async function settleOpenTraces(): Promise<void> {
  try {
    const tabs = await chrome.tabs.query({});
    const ids = new Set(tabs.map((tab) => tab.id).filter((id): id is number => typeof id === "number"));
    await runtime.settle(ids);
  } catch (error) {
    reportError(error, { where: "publish_process.maintenance" });
  }
}

export function startExtensionProcessMaintenance(): void {
  void settleOpenTraces();
}

export async function noteTraditionalDispatch(
  traceIds: string[],
  state: "waiting" | "started" | "abandoned" | "failed",
  draft?: Parameters<typeof buildContentMetadata>[0],
): Promise<void> {
  await runtime.flush();
  runtime.noteDispatch(traceIds, state, draft ? buildContentMetadata(draft) : undefined);
  await runtime.flush();
}

export function getTraceIdForPlatform(
  processTraceIds: Record<string, string> | undefined,
  platform: string,
  tabId?: number,
): string | undefined {
  return (
    (tabId === undefined ? undefined : processTraceIds?.[`${platform}:tab:${tabId}`]) ?? processTraceIds?.[platform]
  );
}

export function publishProcessMessageHandler(
  request: {
    type?: string;
    traceId?: string;
    action?: string;
    status?: unknown;
    error?: unknown;
    data?: { taskIds?: string[]; ownerId?: string; ackEventIds?: string[] };
  } & PageSpanMessage,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void,
): boolean {
  if (request.action === "MULTIPOST_EXTENSION_PUBLISH_TAB_OUTCOME") {
    const tabId = sender.tab?.id;
    const status = request.status;
    if (typeof tabId !== "number" || (status !== "filled" && status !== "needs_user" && status !== "failed")) {
      return false;
    }
    void (async () => {
      try {
        const finished = await runtime.finishTabInjector(
          tabId,
          status === "failed" ? "failed" : "unknown",
          status === "needs_user" ? PUBLISH_PROCESS_REASON.manualPending : undefined,
        );
        if (finished) {
          setTimeout(() => void uploadPublishProcessEvents(), 3000);
        }
        sendResponse({ ok: finished });
      } catch (error) {
        reportError(error, { where: "publish_process.tab_outcome" });
        try {
          sendResponse({ ok: false });
        } catch {
          /* Receiver may already be closed. */
        }
      }
    })();
    return true;
  }
  if (request.action === "MULTIPOST_EXTENSION_PROCESS_EVENTS") {
    void (async () => {
      try {
        const origin = sender.origin ?? (sender.url ? new URL(sender.url).origin : "");
        const result = await runtime.poll({
          ownerId: request.data?.ownerId,
          origin,
          taskIds: request.data?.taskIds,
          ackEventIds: request.data?.ackEventIds,
        });
        sendResponse(result);
      } catch (error) {
        reportError(error, { where: "publish_process.poll" });
        sendResponse({ events: [] });
      }
    })();
    return true;
  }
  if (request.type !== "MULTIPOST_PUBLISH_PROCESS") return false;
  const traceId = typeof request.traceId === "string" ? request.traceId : "";
  if (!traceId) {
    sendResponse({ ok: false });
    return false;
  }
  const tabId = sender.tab?.id;
  void (async () => {
    try {
      await runtime.flush();
      const accepted = runtime.acceptPageEvent(traceId, tabId, request);
      await runtime.flush();
      sendResponse({ ok: accepted });
    } catch (error) {
      reportError(error, { where: "publish_process.accept_page_event", platform: request.platform });
      try {
        sendResponse({ ok: false });
      } catch {
        /* Receiver may already be closed. */
      }
      /* A probe message must not reject the publisher. */
    }
  })();
  return true;
}
