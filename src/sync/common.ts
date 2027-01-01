import { reportError } from "~observability/error-reporter";
import { resolvePublishTelemetryScope } from "../background/publish-process-core";
import { PUBLISH_PROCESS_REASON, type PublishProcessReason } from "../publish-process-contract/index";
import { getAccountInfoFromPlatformInfo, getAccountInfoFromPlatformInfos } from "./account";
import { ArticleInfoMap } from "./article";
import { DynamicInfoMap } from "./dynamic";
import { getExtraConfigFromPlatformInfo, getExtraConfigFromPlatformInfos } from "./extraconfig";
import { PodcastInfoMap } from "./podcast";
import { VideoInfoMap } from "./video";

export type InjectorOutcome =
  | { mpInjector: 1; ok: true }
  | { mpInjector: 1; ok: true; needsUser: string }
  | { mpInjector: 1; ok: false; error: string };

export interface SyncDataPlatform {
  name: string;
  injectUrl?: string;
  extraConfig?:
    | {
        customInjectUrls?: string[]; // Beta 功能，用于自定义注入 URL
      }
    | unknown;
}

export interface PublishProcessTelemetry {
  requestId: string;
  ownerId: string;
}

export interface SyncData {
  platforms: SyncDataPlatform[];
  isAutoPublish: boolean;
  data: DynamicData | ArticleData | VideoData | PodcastData;
  origin?: DynamicData | ArticleData | VideoData | PodcastData; // Beta 功能，用于临时存储，发布时不需要提供该字段
  telemetry?: PublishProcessTelemetry;
  processTraceIds?: Record<string, string>;
  issuerOrigin?: string;
}

/** Keep the publish trace attached when a popup processor returns a new payload. */
export function retainPublishTrace<T extends SyncData>(original: SyncData, processed: T): T {
  return {
    ...processed,
    telemetry: processed.telemetry ?? original.telemetry,
    processTraceIds: processed.processTraceIds ?? original.processTraceIds,
    issuerOrigin: processed.issuerOrigin ?? original.issuerOrigin,
  };
}

export interface DynamicData {
  title: string;
  content: string;
  images: FileData[];
  videos: FileData[];
  tags?: string[];
  scheduledPublishTime?: number;
}

export interface PodcastData {
  title: string;
  description: string;
  audio: FileData;
  cover?: FileData;
  tags?: string[];
  category?: string | number;
}

export interface FileData {
  name: string;
  url: string;
  type?: string;
  size?: number;
}

export interface ArticleData {
  title: string;
  digest: string;
  cover: FileData;
  htmlContent: string;
  markdownContent: string;
  content?: string; // API-created tasks may carry the body here instead of htmlContent
  images?: FileData[]; // 发布时可不提供该字段
  tags?: string[];
  category?: string | number; // 平台分类 ID 或名称
  original?: boolean; // 原创声明
  allowComment?: boolean;
  wordFileData?: FileData;
  scheduledPublishTime?: number;
}

export interface VideoData {
  title: string;
  content: string;
  video: FileData;
  tags?: string[];
  cover?: FileData;
  verticalCover?: FileData;
  horizontalCover?: FileData;
  cover4x3?: FileData;
  videoFile?: File; // 原始 File 对象，用于避免 blob URL 问题
  scheduledPublishTime?: number;
  category?: string | number; // 平台分区 ID（如 B 站 tid，YouTube category）
  original?: boolean; // 原创声明
  collectionId?: string | number; // 合集/系列 ID（如 B 站 list_id）
  description?: string; // 描述（独立于 content/简介）
}

export interface PlatformInfo {
  type: "DYNAMIC" | "VIDEO" | "ARTICLE" | "PODCAST";
  name: string;
  homeUrl: string;
  faviconUrl?: string;
  iconifyIcon?: string;
  platformName: string;
  injectUrl: string;
  injectFunction: (data: SyncData) => Promise<InjectorOutcome>;
  tags?: string[];
  accountKey: string;
  accountInfo?: AccountInfo;
  extraConfig?: unknown;
}

export interface AccountInfo {
  provider: string;
  accountId: string;
  username: string;
  description?: string;
  profileUrl?: string;
  avatarUrl?: string;
  extraData: unknown;
}

export const infoMap: Record<string, PlatformInfo> = {
  ...DynamicInfoMap,
  ...ArticleInfoMap,
  ...VideoInfoMap,
  ...PodcastInfoMap,
};

export async function getPlatformInfo(platform: string): Promise<PlatformInfo | null> {
  const platformInfo = infoMap[platform];
  if (platformInfo) {
    return await getExtraConfigFromPlatformInfo(await getAccountInfoFromPlatformInfo(platformInfo));
  }
  return null;
}

export function getRawPlatformInfo(platform: string): PlatformInfo | null {
  return infoMap[platform];
}

export async function getPlatformInfos(type?: "DYNAMIC" | "VIDEO" | "ARTICLE" | "PODCAST"): Promise<PlatformInfo[]> {
  const platformInfos: PlatformInfo[] = [];
  for (const info of Object.values(infoMap)) {
    if (type && info.type !== type) continue;
    platformInfos.push(info);
  }

  return await getExtraConfigFromPlatformInfos(await getAccountInfoFromPlatformInfos(platformInfos));
}

type PublishProcessTelemetryModule = typeof import("~background/publish-process");
let registeredTelemetry: PublishProcessTelemetryModule | null = null;

/**
 * MV3 service workers cannot run dynamic import() (Parcel lowers it to importScripts, which fails after
 * startup), so the background registers its statically imported telemetry module here.
 */
export function registerPublishProcessTelemetry(telemetry: PublishProcessTelemetryModule): void {
  registeredTelemetry = telemetry;
}

async function loadPublishProcessTelemetry(): Promise<PublishProcessTelemetryModule | null> {
  if (registeredTelemetry) return registeredTelemetry;
  try {
    return await import("~background/publish-process");
  } catch (error) {
    console.warn("[publish-process] telemetry unavailable", error);
    return null;
  }
}

const SMZDM_TOUGAO_URL = "https://post.smzdm.com/tougao/";

type EntryFetchLike = (input: string, init?: RequestInit) => Promise<Pick<Response, "ok" | "text">>;

/**
 * Extracts the href from the first `<a ...>` tag carrying the `release-new` class.
 * Uses pure HTML attribute scanning so it works inside MV3 service workers where DOMParser is unavailable.
 */
export function extractSmzdmReleaseNewUrl(html: string, baseUrl = SMZDM_TOUGAO_URL): string | null {
  const anchorTagRegex = /<a\b([^>]*)>/gi;
  let match: RegExpExecArray | null = anchorTagRegex.exec(html);
  while (match !== null) {
    const attrs = match[1];
    const classMatch = attrs.match(/\bclass\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
    const classValue = classMatch?.[1] ?? classMatch?.[2] ?? classMatch?.[3] ?? "";
    if (/(?:^|\s)release-new(?:\s|$)/.test(classValue)) {
      const hrefMatch = attrs.match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/i);
      const rawHref = (hrefMatch?.[1] ?? hrefMatch?.[2] ?? hrefMatch?.[3] ?? "").replace(/&amp;/g, "&").trim();
      if (!rawHref) return null;
      try {
        const resolved = new URL(rawHref, baseUrl);
        if (resolved.protocol !== "https:" && resolved.protocol !== "http:") return null;
        return resolved.toString();
      } catch {
        return null;
      }
    }
    match = anchorTagRegex.exec(html);
  }
  return null;
}

async function resolveSmzdmArticleEntryUrl(fetchImpl: EntryFetchLike): Promise<string> {
  try {
    const response = await fetchImpl(SMZDM_TOUGAO_URL, { credentials: "include" });
    if (!response.ok) return SMZDM_TOUGAO_URL;
    const html = await response.text();
    return extractSmzdmReleaseNewUrl(html, SMZDM_TOUGAO_URL) ?? SMZDM_TOUGAO_URL;
  } catch {
    return SMZDM_TOUGAO_URL;
  }
}

const PLATFORM_ENTRY_RESOLVERS: Record<string, (fetchImpl: EntryFetchLike) => Promise<string>> = {
  ARTICLE_SMZDM: resolveSmzdmArticleEntryUrl,
};

/**
 * Resolves a platform's dynamic publish entry URL before opening its tab.
 * Falls back cleanly to `fallbackUrl` (or the platform's login/投稿 page) on any failure.
 */
export async function resolvePlatformEntryUrl(
  platformName: string,
  fallbackUrl: string,
  fetchImpl: EntryFetchLike = fetch,
): Promise<string> {
  const resolver = PLATFORM_ENTRY_RESOLVERS[platformName];
  if (!resolver) return fallbackUrl;
  return resolver(fetchImpl);
}

// Inject || 注入 || START
export async function createTabsForPlatforms(data: SyncData) {
  const tabs: { tab: chrome.tabs.Tab; platformInfo: SyncDataPlatform }[] = [];
  let groupId: number | undefined;
  const seen = new Set<string>();
  const scope = resolvePublishTelemetryScope(data);
  const telemetry = scope ? ((await loadPublishProcessTelemetry()) ?? undefined) : undefined;
  for (const selected of data.platforms) {
    const config = selected.extraConfig as { customInjectUrls?: string[] } | undefined;
    const hasCustomInjectUrls = Boolean(config?.customInjectUrls?.length);
    const urls = hasCustomInjectUrls
      ? (config?.customInjectUrls ?? [])
      : [selected.injectUrl ?? infoMap[selected.name]?.injectUrl];
    for (const rawUrl of urls) {
      if (!rawUrl) continue;
      const url = hasCustomInjectUrls ? rawUrl : await resolvePlatformEntryUrl(selected.name, rawUrl);
      const platform = { ...selected, injectUrl: url };
      const tab = await chrome.tabs.create({ url });
      if (telemetry && scope && tab.id !== undefined) {
        try {
          data.processTraceIds ??= {};
          let id = !seen.has(platform.name) ? data.processTraceIds[platform.name] : undefined;
          if (!id)
            id = telemetry.registerTraditionalTraces(
              [platform.name],
              scope.ownerId,
              scope.issuerOrigin,
              scope.requestId,
              data.data,
            )[platform.name];
          if (id) {
            data.processTraceIds[`${platform.name}:tab:${tab.id}`] = id;
            data.processTraceIds[platform.name] ??= id;
          }
        } catch {
          /* Metadata errors cannot prevent a platform tab from opening. */
        }
      }
      seen.add(platform.name);
      await injectScriptsToTabs([{ tab, platformInfo: platform }], data);
      if (tab.id !== undefined) {
        await chrome.tabs.update(tab.id, { active: true });
        if (groupId === undefined) {
          groupId = await chrome.tabs.group({ tabIds: [tab.id] });
          await chrome.tabGroups.update(groupId, {
            color: "blue",
            title: `MultiPost-${new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}`,
          });
        } else await chrome.tabs.group({ tabIds: [tab.id], groupId });
      }
      tabs.push({ tab, platformInfo: platform });
    }
  }
  return tabs;
}

export async function injectScriptsToTabs(
  tabs: { tab: chrome.tabs.Tab; platformInfo: SyncDataPlatform }[],
  data: SyncData,
) {
  const scope = resolvePublishTelemetryScope(data);
  const telemetry = scope ? await loadPublishProcessTelemetry() : null;
  const tracked = Boolean(telemetry && scope);
  if (tracked && telemetry && scope && (!data.processTraceIds || Object.keys(data.processTraceIds).length === 0)) {
    try {
      data.processTraceIds = telemetry.registerTraditionalTraces(
        tabs.map((item) => item.platformInfo.name),
        scope.ownerId,
        scope.issuerOrigin,
        scope.requestId,
        data.data,
      );
    } catch (error) {
      console.warn("[publish-process] trace registration failed", error);
    }
  }

  for (const item of tabs) {
    const tab = item.tab;
    const platform = item.platformInfo;
    if (!tab.id) continue;
    let started = false;
    const run = () => {
      if (started) return;
      started = true;
      void injectOneTab(tab, platform, data, telemetry, tracked).catch((error) => {
        console.error("注入脚本失败:", error);
        reportError(error, { where: "sync.inject_tab", platform: platform.name });
        if (typeof tab.id === "number") {
          broadcastTabOutcome({
            action: "MULTIPOST_EXTENSION_PUBLISH_TAB_OUTCOME",
            tabId: tab.id,
            platformName: platform.name,
            status: "failed",
            error: String((error as Error)?.message ?? error),
          });
        }
      });
    };
    if (tab.status === "complete") run();
    chrome.tabs.onUpdated.addListener(function listener(tabId, info) {
      if (tabId === tab.id && info.status === "complete") {
        chrome.tabs.onUpdated.removeListener(listener);
        run();
      }
    });
  }
}

export interface PublishTabOutcomeMessage {
  action: "MULTIPOST_EXTENSION_PUBLISH_TAB_OUTCOME";
  tabId: number;
  platformName: string;
  status: "filled" | "needs_user" | "failed";
  error?: string;
}

export function isInjectorOutcome(value: unknown): value is InjectorOutcome {
  if (typeof value !== "object" || value === null) return false;
  const candidate = value as { mpInjector?: unknown; ok?: unknown; needsUser?: unknown; error?: unknown };
  if (candidate.mpInjector !== 1 || typeof candidate.ok !== "boolean") return false;
  if (candidate.ok === true) {
    return candidate.needsUser === undefined || typeof candidate.needsUser === "string";
  }
  return candidate.error === undefined || typeof candidate.error === "string";
}

export function resolveInjectorOutcome(
  results: ReadonlyArray<{ result?: unknown }> | undefined,
  noResultFallback: string,
): {
  status: "filled" | "needs_user" | "failed";
  telemetryOutcome: "unknown" | "failed";
  telemetryReason?: PublishProcessReason;
  error?: string;
  reportMessage?: string;
} {
  const result = results?.[0]?.result;
  if (isInjectorOutcome(result) && result.ok === true) {
    const needsUser =
      "needsUser" in result && typeof result.needsUser === "string" && result.needsUser.trim()
        ? result.needsUser.trim()
        : undefined;
    if (needsUser) {
      return {
        status: "needs_user",
        telemetryOutcome: "unknown",
        telemetryReason: PUBLISH_PROCESS_REASON.manualPending,
        error: needsUser,
      };
    }
    return { status: "filled", telemetryOutcome: "unknown" };
  }
  const explicitError =
    isInjectorOutcome(result) && result.ok === false && typeof result.error === "string" && result.error.trim()
      ? result.error
      : undefined;
  return {
    status: "failed",
    telemetryOutcome: "failed",
    error: explicitError || noResultFallback,
    reportMessage: explicitError || "injector returned no result",
  };
}

function broadcastTabOutcome(payload: PublishTabOutcomeMessage): void {
  try {
    const maybePromise = chrome.runtime?.sendMessage?.(payload);
    if (maybePromise && typeof (maybePromise as Promise<unknown>).catch === "function") {
      void (maybePromise as Promise<unknown>).catch(() => undefined);
    }
  } catch {
    /* Ignore missing receiver errors when the publish window is not open. */
  }
}

const FRAME_REMOVED_ERROR_RE =
  /Frame with ID \d+ was removed|frame was removed|No frame with id|The tab was closed|Cannot access contents of the page/i;
const TAB_CLOSED_ERROR_RE = /The tab was closed/i;
const MAX_FRAME_REMOVED_RETRIES = 2;
const FRAME_RETRY_WAIT_TIMEOUT_MS = 30_000;
const FRAME_RETRY_SETTLE_MS = 500;

function extractErrorMessage(error: unknown): string {
  if (typeof error === "object" && error !== null && typeof (error as { message?: unknown }).message === "string") {
    const msg = (error as { message: string }).message.trim();
    if (msg) return msg;
  }
  return String(error ?? "");
}

export function isFrameRemovedError(error: unknown): boolean {
  return FRAME_REMOVED_ERROR_RE.test(extractErrorMessage(error));
}

async function getTabSnapshot(tabId: number): Promise<{ known: boolean; tab: chrome.tabs.Tab | null }> {
  if (typeof chrome.tabs?.get !== "function") {
    return { known: false, tab: null };
  }
  try {
    const tab = await chrome.tabs.get(tabId);
    return { known: true, tab: tab ?? null };
  } catch {
    return { known: true, tab: null };
  }
}

async function shouldRetryFrameRemovedError(tabId: number, error: unknown): Promise<boolean> {
  if (!isFrameRemovedError(error)) return false;
  const message = extractErrorMessage(error);
  const snapshot = await getTabSnapshot(tabId);
  if (TAB_CLOSED_ERROR_RE.test(message)) {
    return snapshot.known && snapshot.tab !== null;
  }
  if (snapshot.known && snapshot.tab === null) {
    return false;
  }
  return true;
}

async function waitForTabCompleteForRetry(tabId: number, timeoutMs: number, settleMs: number): Promise<boolean> {
  const snapshot = await getTabSnapshot(tabId);
  if (snapshot.known && snapshot.tab === null) return false;

  const hasOnUpdated = typeof chrome.tabs?.onUpdated?.addListener === "function";
  const hasOnRemoved = typeof chrome.tabs?.onRemoved?.addListener === "function";

  if (!hasOnUpdated) {
    if (settleMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, settleMs));
    }
    return true;
  }

  return await new Promise<boolean>((resolve) => {
    let settled = false;
    let sawLoading = snapshot.known && snapshot.tab?.status !== "complete";
    let settleTimer: ReturnType<typeof setTimeout> | undefined;
    let deadlineTimer: ReturnType<typeof setTimeout> | undefined;

    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      if (settleTimer !== undefined) clearTimeout(settleTimer);
      if (deadlineTimer !== undefined) clearTimeout(deadlineTimer);
      try {
        chrome.tabs.onUpdated.removeListener(onUpdated);
      } catch {
        /* Ignore listener cleanup errors. */
      }
      if (hasOnRemoved) {
        try {
          chrome.tabs.onRemoved.removeListener(onRemoved);
        } catch {
          /* Ignore listener cleanup errors. */
        }
      }
      resolve(ok);
    };

    const onUpdated = (updatedTabId: number, info: chrome.tabs.TabChangeInfo) => {
      if (updatedTabId !== tabId) return;
      if (info.status === "loading") {
        sawLoading = true;
        if (settleTimer !== undefined) {
          clearTimeout(settleTimer);
          settleTimer = undefined;
        }
        return;
      }
      if (info.status === "complete") {
        finish(true);
      }
    };

    const onRemoved = (removedTabId: number) => {
      if (removedTabId === tabId) finish(false);
    };

    chrome.tabs.onUpdated.addListener(onUpdated);
    if (hasOnRemoved) chrome.tabs.onRemoved.addListener(onRemoved);

    deadlineTimer = setTimeout(() => {
      void getTabSnapshot(tabId).then((latest) => {
        finish(!latest.known || latest.tab !== null);
      });
    }, timeoutMs);

    if (!sawLoading) {
      settleTimer = setTimeout(() => {
        finish(true);
      }, settleMs);
    }
  });
}

export async function injectOneTab(
  tab: chrome.tabs.Tab,
  platform: SyncDataPlatform,
  data: SyncData,
  telemetry: Pick<
    typeof import("~background/publish-process"),
    "getTraceIdForPlatform" | "finishInjector" | "prepareInjector" | "restoreInjectorProbes"
  > | null,
  tracked: boolean,
  options?: {
    platformInfo?: Pick<PlatformInfo, "injectFunction">;
    onError?: typeof reportError;
    maxFrameRetries?: number;
    retryWaitTimeoutMs?: number;
    retrySettleMs?: number;
  },
): Promise<void> {
  const info = options?.platformInfo ?? (await getPlatformInfo(platform.name));
  if (!tab.id) return;
  if (!info) {
    const noResultFallback = chrome.i18n?.getMessage?.("publishErrorNoResult") || "injector returned no result";
    broadcastTabOutcome({
      action: "MULTIPOST_EXTENSION_PUBLISH_TAB_OUTCOME",
      tabId: tab.id,
      platformName: platform.name,
      status: "failed",
      error: noResultFallback,
    });
    return;
  }
  const tabId = tab.id;
  const errorReporter = options?.onError ?? reportError;
  const maxFrameRetries = options?.maxFrameRetries ?? MAX_FRAME_REMOVED_RETRIES;
  const retryWaitTimeoutMs = options?.retryWaitTimeoutMs ?? FRAME_RETRY_WAIT_TIMEOUT_MS;
  const retrySettleMs = options?.retrySettleMs ?? FRAME_RETRY_SETTLE_MS;
  let traceId = telemetry?.getTraceIdForPlatform(data.processTraceIds, platform.name, tabId);

  const prepareIfTracked = async () => {
    if (!tracked || !telemetry || !traceId) return;
    try {
      traceId = await telemetry.prepareInjector(traceId, tabId, info.injectFunction.toString(), data);
      data.processTraceIds ??= {};
      data.processTraceIds[`${platform.name}:tab:${tabId}`] = traceId;
    } catch (error) {
      console.warn("[publish-process] probe setup failed", error);
    }
  };

  const runAttempt = (attempt: number) => {
    const pending = chrome.scripting.executeScript({
      target: { tabId },
      func: info.injectFunction,
      args: [data],
    });
    void pending.then(
      (results) => {
        const noResultFallback = chrome.i18n?.getMessage?.("publishErrorNoResult") || "injector returned no result";
        const resolved = resolveInjectorOutcome(results, noResultFallback);
        if (tracked && telemetry && traceId) {
          if (resolved.telemetryReason) {
            telemetry.finishInjector(traceId, resolved.telemetryOutcome, resolved.telemetryReason);
          } else {
            telemetry.finishInjector(traceId, resolved.telemetryOutcome);
          }
        }
        if (resolved.status === "failed") {
          errorReporter(new Error(resolved.reportMessage || "injector returned no result"), {
            where: "sync.injector_outcome",
            platform: platform.name,
          });
          broadcastTabOutcome({
            action: "MULTIPOST_EXTENSION_PUBLISH_TAB_OUTCOME",
            tabId,
            platformName: platform.name,
            status: "failed",
            error: resolved.error,
          });
        } else if (resolved.status === "needs_user") {
          broadcastTabOutcome({
            action: "MULTIPOST_EXTENSION_PUBLISH_TAB_OUTCOME",
            tabId,
            platformName: platform.name,
            status: "needs_user",
            error: resolved.error,
          });
        } else {
          broadcastTabOutcome({
            action: "MULTIPOST_EXTENSION_PUBLISH_TAB_OUTCOME",
            tabId,
            platformName: platform.name,
            status: "filled",
          });
        }
        if (tracked && telemetry) {
          void telemetry.restoreInjectorProbes(tabId);
        }
      },
      async (error) => {
        const retryable = await shouldRetryFrameRemovedError(tabId, error);
        if (retryable && attempt < maxFrameRetries) {
          const stillOpen = await waitForTabCompleteForRetry(tabId, retryWaitTimeoutMs, retrySettleMs);
          if (stillOpen) {
            await prepareIfTracked();
            runAttempt(attempt + 1);
            return;
          }
        }
        const rawMessage = extractErrorMessage(error);
        const reportedError = retryable ? `页面在填写时刷新了，请重试：${rawMessage}` : String(error);
        console.error("注入脚本失败:", error);
        errorReporter(error, { where: "sync.execute_script", platform: platform.name });
        if (tracked && telemetry && traceId) telemetry.finishInjector(traceId, "failed");
        broadcastTabOutcome({
          action: "MULTIPOST_EXTENSION_PUBLISH_TAB_OUTCOME",
          tabId,
          platformName: platform.name,
          status: "failed",
          error: reportedError,
        });
        if (tracked && telemetry) {
          void telemetry.restoreInjectorProbes(tabId);
        }
      },
    );
  };

  await prepareIfTracked();
  runAttempt(0);
}
// Inject || 注入 || END
