export interface MessageSenderLike {
  origin?: string;
  url?: string;
  tab?: {
    windowId?: number;
    url?: string;
  };
}

export interface PublishSyncDataLike {
  platforms: Array<{ name: string; injectUrl?: string; extraConfig?: unknown }>;
  data?: unknown;
  telemetry?: { requestId?: string; ownerId?: string };
  processTraceIds?: Record<string, string>;
  issuerOrigin?: string;
}

export interface CreatedTabLike<TPlatform = { name: string }> {
  tab: { id?: number };
  platformInfo: TPlatform;
}

export function resolveMessageIssuerOrigin(sender?: MessageSenderLike): string | undefined {
  if (sender?.origin) return sender.origin;
  const candidateUrl = sender?.url ?? sender?.tab?.url;
  if (candidateUrl) {
    try {
      return new URL(candidateUrl).origin;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export interface PublishMessageHandlerDeps<
  TData extends PublishSyncDataLike,
  TTab extends CreatedTabLike = CreatedTabLike,
> {
  popupContexts: ReturnType<typeof createPublishPopupContexts<TData>>;
  getExtensionId(): string;
  getExtensionUrl(path: string): string;
  createPopupWindow(url: string): Promise<{ id?: number } | undefined>;
  focusWindow(windowId: number): Promise<unknown>;
  createTabsForPlatforms(data: TData): Promise<TTab[]>;
  addTabsManagerMessages(message: { syncData: TData; tabs: TTab[] }): void;
  registerTraditionalTraces(
    platforms: string[],
    ownerId: string | undefined,
    issuerOrigin: string,
    requestId?: string,
    content?: unknown,
  ): Record<string, string>;
  noteTraditionalDispatch(
    traceIds: string[],
    state: "waiting" | "started" | "abandoned" | "failed",
    content?: unknown,
  ): Promise<void>;
  traditionalHandoffResponse(
    extensionId: string,
    processTraceIds?: Record<string, string>,
  ): { status: "received"; extensionId: string; taskIds: string[]; processTraceIds: string[] };
  flushPublishProcessWrites(): Promise<void>;
  reportError(error: unknown, ctx: { where: string; platform?: string; extra?: Record<string, unknown> }): void;
}

export function createPublishMessageHandler<
  TData extends PublishSyncDataLike,
  TTab extends CreatedTabLike = CreatedTabLike,
>(deps: PublishMessageHandlerDeps<TData, TTab>) {
  return (
    request: { action?: string; data?: unknown; popupContextId?: unknown },
    sender: MessageSenderLike | undefined,
    sendResponse: (response?: unknown) => void,
  ): boolean => {
    if (request.action === "MULTIPOST_EXTENSION_PUBLISH") {
      const data = request.data as TData;
      const issuerOrigin = resolveMessageIssuerOrigin(sender);
      // Always bind issuerOrigin from the message sender; never trust a page-supplied value.
      data.issuerOrigin = issuerOrigin;
      data.processTraceIds = undefined;
      if (data.telemetry?.ownerId && issuerOrigin) {
        try {
          data.processTraceIds = deps.registerTraditionalTraces(
            data.platforms.map((platform) => platform.name),
            data.telemetry.ownerId,
            issuerOrigin,
            data.telemetry.requestId,
            data.data,
          );
        } catch (error) {
          console.warn("[publish-process] trace registration failed", error);
        }
      }
      let responded = false;
      const replyHandoff = () => {
        if (responded) return;
        responded = true;
        try {
          sendResponse(deps.traditionalHandoffResponse(deps.getExtensionId(), data.processTraceIds));
        } catch {
          /* Caller closed. */
        }
      };
      void (async () => {
        const ids = Object.values(data.processTraceIds ?? {});
        const contextId = await deps.popupContexts.create(data, ids);
        replyHandoff();
        // Record initial waiting telemetry after acknowledging handoff so large batches do not hit Web timeouts.
        const waitingPromise = deps
          .noteTraditionalDispatch(ids, "waiting", data.data)
          .catch((error) => deps.reportError(error, { where: "background.publish_handoff_telemetry" }));
        try {
          const popup = await deps.createPopupWindow(deps.getExtensionUrl(`tabs/publish.html?contextId=${contextId}`));
          if (popup?.id !== undefined) await deps.popupContexts.bind(contextId, popup.id);
        } catch (error) {
          deps.reportError(error, { where: "background.publish_popup_create" });
          await waitingPromise;
          await deps
            .noteTraditionalDispatch(ids, "failed")
            .catch((noteError) => deps.reportError(noteError, { where: "background.publish_handoff_telemetry" }));
        }
      })().catch((error) => {
        deps.reportError(error, { where: "background.publish_handoff" });
        replyHandoff();
      });
      return true;
    }

    if (request.action === "MULTIPOST_EXTENSION_PUBLISH_REQUEST_SYNC_DATA") {
      if (!sender?.url?.startsWith(deps.getExtensionUrl("tabs/publish.html"))) {
        sendResponse({ syncData: null });
        return false;
      }
      void deps.popupContexts
        .get(request.popupContextId, sender.tab?.windowId)
        .then((data) => sendResponse({ syncData: data ?? null }))
        .catch(() => sendResponse({ syncData: null }));
      return true;
    }

    if (request.action === "MULTIPOST_EXTENSION_PUBLISH_NOW") {
      const data = request.data as TData;
      if (Array.isArray(data.platforms) && data.platforms.length > 0) {
        void (async () => {
          let createdTabs: TTab[] = [];
          let responded = false;
          const replySuccess = () => {
            if (responded) return;
            responded = true;
            const handoff = deps.traditionalHandoffResponse(deps.getExtensionId(), data.processTraceIds);
            sendResponse({
              tabs: createdTabs.map((t) => ({
                tab: t.tab,
                platformInfo: t.platformInfo,
              })),
              taskIds: handoff.taskIds,
              processTraceIds: handoff.processTraceIds,
            });
          };
          try {
            const context = await deps.popupContexts.get(request.popupContextId, sender?.tab?.windowId);
            if (context) {
              data.telemetry = context.telemetry;
              data.processTraceIds = context.processTraceIds;
            } else {
              data.processTraceIds = undefined;
            }
            const senderOrigin = resolveMessageIssuerOrigin(sender);
            const extensionId = deps.getExtensionId();
            const extensionUrlOrigin = resolveMessageIssuerOrigin({ url: deps.getExtensionUrl("") });
            const isOwnExtensionSender = Boolean(
              senderOrigin &&
                (senderOrigin === extensionUrlOrigin ||
                  (extensionId && senderOrigin === `chrome-extension://${extensionId}`)),
            );
            const isUnknownPopupOrigin = !context && (!senderOrigin || isOwnExtensionSender);
            const ownerId = data.telemetry?.ownerId?.trim() || undefined;
            // Trust only the sender-bound origin stored in popupContexts, or a non-extension sender itself.
            // Without popup context (e.g. after a service worker restart), an extension popup sender does not
            // reveal the original issuer: suppress both ownerless extension attribution and owned registration.
            const issuerOrigin = context ? context.issuerOrigin : isUnknownPopupOrigin ? undefined : senderOrigin;
            data.issuerOrigin = issuerOrigin ?? (isUnknownPopupOrigin && !ownerId ? "null" : undefined);
            if (ownerId && issuerOrigin && !data.processTraceIds) {
              data.processTraceIds = deps.registerTraditionalTraces(
                data.platforms.map((platform) => platform.name),
                ownerId,
                issuerOrigin,
                data.telemetry?.requestId,
                data.data,
              );
            }
            const selected = new Set(data.platforms.map((platform) => platform.name));
            const previous = data.processTraceIds ?? {};
            const removed = Object.entries(previous)
              .filter(([name]) => !name.includes(":tab:") && !selected.has(name))
              .map(([, id]) => id);
            if (removed.length) await deps.noteTraditionalDispatch(removed, "abandoned");
            const next: Record<string, string> = {};
            for (const name of selected) if (previous[name]) next[name] = previous[name];
            if (ownerId && issuerOrigin) {
              const added = [...selected].filter((name) => !next[name]);
              if (added.length) {
                Object.assign(
                  next,
                  deps.registerTraditionalTraces(added, ownerId, issuerOrigin, data.telemetry?.requestId, data.data),
                );
              }
            }
            data.processTraceIds = next;
            const ids = Object.values(next);
            await deps.popupContexts.dispatch(request.popupContextId, ids);
            await deps.noteTraditionalDispatch(ids, "started", data.data);
            createdTabs = await deps.createTabsForPlatforms(data);

            deps.addTabsManagerMessages({
              syncData: data,
              tabs: createdTabs.map((t) => ({
                tab: t.tab,
                platformInfo: t.platformInfo,
              })) as TTab[],
            });

            if (sender?.tab?.windowId !== undefined) await deps.focusWindow(sender.tab.windowId);

            await deps.flushPublishProcessWrites();
            replySuccess();
          } catch (error) {
            deps.reportError(error, {
              where: "background.publish_now",
              extra: { platformCount: data.platforms.length, tabsCreated: createdTabs.length },
            });
            console.error("创建标签页或分组时出错:", error);
            if (createdTabs.length === 0) {
              await deps.noteTraditionalDispatch(Object.values(data.processTraceIds ?? {}), "failed");
              if (!responded) {
                responded = true;
                try {
                  sendResponse({
                    error: String(error instanceof Error ? error.message : error),
                    tabs: [],
                    taskIds: [],
                    processTraceIds: [],
                  });
                } catch {
                  /* Caller closed. */
                }
              }
            } else {
              try {
                replySuccess();
              } catch {
                /* Caller closed. */
              }
            }
          }
        })();
      }
      // Claim this action regardless of platform count, mirroring the original blanket return-true:
      // the success path responds asynchronously; empty paths intentionally send no response.
      return true;
    }

    return false;
  };
}

interface PopupRecord {
  id: string;
  windowId?: number;
  traceIds: string[];
  dispatched: boolean;
  createdAt: number;
}
interface Disk {
  load(): Promise<unknown>;
  save(records: PopupRecord[]): Promise<void>;
}
/** Business payloads stay in memory; only opaque lifecycle identifiers are persisted. */
export function createPublishPopupContexts<T>(disk: Disk) {
  const records = new Map<string, PopupRecord>();
  const payloads = new Map<string, T>();
  let loaded = false;
  let writing: Promise<void> = Promise.resolve();
  let loading: Promise<void> | undefined;
  async function hydrate() {
    if (loaded) return;
    if (!loading)
      loading = (async () => {
        try {
          const raw = await disk.load();
          if (Array.isArray(raw))
            for (const value of raw) {
              if (
                !value ||
                typeof value !== "object" ||
                typeof value.id !== "string" ||
                !Array.isArray(value.traceIds) ||
                typeof value.createdAt !== "number" ||
                Date.now() - value.createdAt > 7 * 86400_000
              )
                continue;
              records.set(value.id, {
                id: value.id,
                createdAt: value.createdAt,
                traceIds: value.traceIds
                  .filter((id: unknown): id is string => typeof id === "string" && /^[\w-]{1,160}$/u.test(id))
                  .slice(0, 64),
                dispatched: value.dispatched === true,
                ...(typeof value.windowId === "number" ? { windowId: value.windowId } : {}),
              });
            }
        } catch {
          /* Corrupt lifecycle metadata cannot expose a payload. */
        }
        loaded = true;
      })();
    await loading;
  }
  async function persist() {
    const snapshot = [...records.values()].slice(-64).map((record) => ({ ...record, traceIds: [...record.traceIds] }));
    writing = writing
      .catch(() => undefined)
      .then(() => disk.save(snapshot))
      .catch(() => undefined);
    await writing;
  }

  return {
    async create(data: T, traceIds: string[]) {
      await hydrate();
      const id = crypto.randomUUID();
      records.set(id, { id, traceIds: traceIds.slice(0, 64), dispatched: false, createdAt: Date.now() });
      payloads.set(id, data);
      while (payloads.size > 16) {
        const oldest = payloads.keys().next().value;
        if (oldest) payloads.delete(oldest);
        else break;
      }
      await persist();
      return id;
    },
    async get(id: unknown, windowId?: number): Promise<T | undefined> {
      await hydrate();
      if (typeof id !== "string") return;
      const record = records.get(id);
      if (!record || (record.windowId !== undefined && windowId !== undefined && record.windowId !== windowId)) return;
      return payloads.get(id);
    },
    async bind(id: string, windowId: number) {
      await hydrate();
      const record = records.get(id);
      if (record) {
        record.windowId = windowId;
        await persist();
      }
    },
    async dispatch(id: unknown, traceIds: string[]) {
      await hydrate();
      if (typeof id !== "string") return;
      const record = records.get(id);
      if (record) {
        record.dispatched = true;
        record.traceIds = traceIds;
        await persist();
      }
    },
    async close(windowId: number) {
      await hydrate();
      const closed: PopupRecord[] = [];
      for (const [id, record] of records) {
        if (record.windowId !== windowId) continue;
        closed.push(record);
        records.delete(id);
        payloads.delete(id);
      }
      await persist();
      return closed;
    },
  };
}
