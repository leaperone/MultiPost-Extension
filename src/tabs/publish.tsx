import "~style.css";
import cssText from "data-text:~style.css";
import { Button, NumberField, ProgressBar, Switch, Tooltip } from "@heroui/react";
import { Storage } from "@plasmohq/storage";
import { AlertCircle, CheckCircle2, Loader2, RefreshCw, X, XCircle } from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { initErrorReporter } from "~observability/error-reporter";
import { resolveArticleBody } from "~sync/article-body";
import {
  type ArticleData,
  type DynamicData,
  type FileData,
  type PodcastData,
  type SyncData,
  type SyncDataPlatform,
  type VideoData,
  injectScriptsToTabs,
  retainPublishTrace,
} from "~sync/common";
import {
  type PublishTabOutcome,
  type PublishTabStatus,
  applyTabOutcomeMessage,
  getRunningElapsedMinutes,
  resolveOutcomeTabId,
  summarizePublishRows,
} from "~utils/publish-state";

initErrorReporter("page");

const storage = new Storage({
  area: "local",
});
const AUTO_CLOSE_KEY = "publish-auto-close";
const AUTO_CLOSE_DELAY_KEY = "publish-auto-close-delay";
const SYNC_CLOSE_TABS_KEY = "publish-sync-close-tabs";
const DEFAULT_AUTO_CLOSE_DELAY = 3 * 60; // 3 minutes in seconds

export function getShadowContainer() {
  return document.querySelector("#test-shadow").shadowRoot.querySelector("#plasmo-shadow-container");
}

export const getShadowHostId = () => "test-shadow";

export const getStyle = () => {
  const style = document.createElement("style");
  style.textContent = cssText;
  return style;
};

// 聚焦到主窗口的函数
const focusMainWindow = async () => {
  const windows = await chrome.windows.getAll();
  const mainWindow = windows.find((window) => window.type === "normal");
  if (mainWindow?.id) {
    await chrome.windows.update(mainWindow.id, { focused: true });
  }
};

const getTitleFromData = (data: SyncData) => {
  const { data: contentData } = data;
  if ("content" in contentData) {
    return contentData.title || contentData.content;
  }
  return contentData.title;
};

interface PublishedTabRow {
  tab: chrome.tabs.Tab;
  platformInfo: SyncDataPlatform;
  status: PublishTabStatus;
  error?: string;
  startedAt: number;
}

export default function Publish() {
  const [title, setTitle] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [isProcessing, setIsProcessing] = useState<boolean>(true);
  const [data, setData] = useState<SyncData | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [publishedTabs, setPublishedTabs] = useState<PublishedTabRow[]>([]);
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [autoClose, setAutoClose] = useState(true);
  const [syncCloseTabs, setSyncCloseTabs] = useState(false);
  const [countdown, setCountdown] = useState<number>(0);
  const [autoCloseDelay, setAutoCloseDelay] = useState<number>(DEFAULT_AUTO_CLOSE_DELAY);
  const autoCloseTimerRef = useRef<number | undefined>(undefined);
  const countdownTimerRef = useRef<number | undefined>(undefined);
  const sysnCloseTabsRef = useRef<boolean>(false);
  const publishedTabsRef = useRef<PublishedTabRow[]>([]);
  const bufferedOutcomesRef = useRef<Map<number, PublishTabOutcome>>(new Map());

  async function processArticle(data: SyncData): Promise<SyncData> {
    setNotice(chrome.i18n.getMessage("processingContent"));
    const parser = new DOMParser();
    const { images, cover } = data.data as ArticleData;
    const { htmlContent, markdownContent } = resolveArticleBody(data.data as ArticleData);
    const doc = parser.parseFromString(htmlContent, "text/html");
    const imgElements = Array.from(doc.getElementsByTagName("img")) as HTMLImageElement[];
    const blobUrls: string[] = [];

    const processedImages: FileData[] = [];
    let processedHtmlContent = htmlContent;
    let processedMarkdownContent = markdownContent;
    let processedCoverImage: FileData | null = null;

    // 处理所有图片
    if (Array.isArray(imgElements) && imgElements.length > 0) {
      for (const img of imgElements) {
        try {
          const originalUrl = img.src;
          // 跳过已经是 blob URL 的图片
          if (originalUrl.startsWith("blob:")) continue;

          // 下载图片并创建 blob URL
          const response = await fetch(originalUrl);
          const blob = await response.blob();
          const blobUrl = URL.createObjectURL(blob);

          // 替换 HTML 中的图片 URL
          img.src = blobUrl;
          blobUrls.push(blobUrl);

          processedImages.push({
            name: images?.find((image) => image.url === originalUrl)?.name || originalUrl.split("/").pop() || blobUrl,
            url: blobUrl,
            type: blob.type,
            size: blob.size,
          });

          // 替换 markdown 中的图片 URL
          const escapedUrl = originalUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const imgRegex = new RegExp(`!\\[.*?\\]\\(${escapedUrl}\\)`, "g");
          processedMarkdownContent = processedMarkdownContent.replace(imgRegex, (match) => {
            return match.replace(originalUrl, blobUrl);
          });
        } catch (error) {
          console.error("处理图片时出错:", error);
          setNotice(chrome.i18n.getMessage("errorProcessImage", [img.src]));
          setErrors((prev) => [...prev, chrome.i18n.getMessage("errorProcessImage", [img.src])]);
        }
      }
    }

    if (cover) {
      processedCoverImage = await processFile(cover);
    }

    processedHtmlContent = doc.documentElement.outerHTML;

    return {
      ...data,
      data: {
        ...data.data,
        htmlContent: processedHtmlContent,
        markdownContent: processedMarkdownContent,
        images: processedImages,
        cover: processedCoverImage || cover,
      },
    };
  }

  const processFile = async (file: FileData, requiredCover = false) => {
    try {
      const response = await fetch(file.url);
      if (requiredCover && !response.ok) throw new Error(`封面下载失败 HTTP ${response.status}`);
      const blob = await response.blob();
      const blobUrl = URL.createObjectURL(blob);
      return {
        ...file,
        url: blobUrl,
      };
    } catch (error) {
      console.error("处理文件时出错:", error);
      setErrors((prev) => [...prev, chrome.i18n.getMessage("errorProcessFile", [file.name])]);
      return file;
    }
  };

  const processDynamic = async (data: SyncData) => {
    setNotice(chrome.i18n.getMessage("processingContent"));
    const { images = [], videos = [] } = data.data as DynamicData;

    const processedImages: FileData[] = [];
    const processedVideos: FileData[] = [];

    if (Array.isArray(images) && images.length > 0) {
      for (const image of images) {
        setNotice(chrome.i18n.getMessage("errorProcessImage", [image.name]));
        processedImages.push(await processFile(image));
      }
    } else {
      console.warn("images 不是一个数组或可迭代对象", images);
    }

    if (Array.isArray(videos) && videos.length > 0) {
      for (const video of videos) {
        setNotice(chrome.i18n.getMessage("errorProcessFile", [video.name]));
        processedVideos.push(await processFile(video));
      }
    } else {
      console.warn("videos 不是一个数组或可迭代对象", videos);
    }

    return {
      ...data,
      data: {
        ...data.data,
        images: processedImages,
        videos: processedVideos,
      },
    };
  };

  const processPodcast = async (data: SyncData) => {
    setNotice(chrome.i18n.getMessage("processingContent"));
    const { audio } = data.data as PodcastData;

    if (!audio) {
      console.warn("音频数据不存在");
      return data;
    }

    const processedAudio = await processFile(audio);
    return {
      ...data,
      data: {
        ...data.data,
        audio: processedAudio,
      },
    };
  };

  const processVideo = async (data: SyncData) => {
    setNotice(chrome.i18n.getMessage("processingContent"));
    const { video, cover, verticalCover, horizontalCover, cover4x3, scheduledPublishTime } = data.data as VideoData;

    if (!video) {
      console.warn("视频数据不存在");
      return data;
    }

    const dual = Boolean(cover4x3 && data.platforms.some((platform) => platform.name === "VIDEO_BILIBILI"));
    const processedVideo = await processFile(video);
    let processedCover: FileData | null = null;
    if (cover) {
      processedCover = await processFile(cover, dual && !horizontalCover);
    }
    let processedVerticalCover: FileData | null = null;
    if (verticalCover) {
      processedVerticalCover = await processFile(verticalCover);
    }
    // 此前漏处理 horizontalCover,导致横版封面以裸 URL 传入注入脚本无法使用
    let processedHorizontalCover: FileData | null = null;
    if (horizontalCover) {
      processedHorizontalCover = await processFile(horizontalCover, dual);
    }
    const processedCover4x3 = dual && cover4x3 ? await processFile(cover4x3, true) : undefined;

    return {
      ...data,
      data: {
        ...data.data,
        video: processedVideo,
        cover: processedCover || cover,
        verticalCover: processedVerticalCover || verticalCover,
        horizontalCover: processedHorizontalCover || horizontalCover,
        cover4x3: processedCover4x3,
        scheduledPublishTime: scheduledPublishTime || 0,
      },
    };
  };

  const handleReloadTab = async (tabId: number) => {
    try {
      const tabInfo = publishedTabs.find((t) => t.tab.id === tabId);
      if (!tabInfo) {
        console.error("找不到要重新加载的标签页信息");
        return;
      }

      const updatedTab = await chrome.tabs.update(tabId, {
        url: tabInfo.platformInfo.injectUrl,
        active: true,
      });

      if (chrome.runtime.lastError) {
        throw new Error(chrome.runtime.lastError.message);
      }

      bufferedOutcomesRef.current.delete(tabId);
      const restartedAt = Date.now();
      setNowMs(restartedAt);
      setPublishedTabs((prev) =>
        prev.map((item) =>
          item.tab.id === tabId
            ? { ...item, tab: updatedTab, status: "running", error: undefined, startedAt: restartedAt }
            : item,
        ),
      );
      publishedTabsRef.current = publishedTabsRef.current.map((t) =>
        t.tab.id === tabId ? { ...t, tab: updatedTab, status: "running", error: undefined, startedAt: restartedAt } : t,
      );

      await injectScriptsToTabs(
        [
          {
            tab: updatedTab,
            platformInfo: tabInfo.platformInfo,
          },
        ],
        data,
      );
    } catch (error) {
      console.error("重新加载标签页失败:", error);
      setErrors((prev) => [...prev, chrome.i18n.getMessage("errorReloadTab", [error.message || "未知错误"])]);
    }
  };

  const handleTabClick = (tabId: number) => {
    chrome.tabs.update(tabId, { active: true });
  };

  const handleTabMiddleClick = (e: React.MouseEvent<HTMLButtonElement>, tabId: number) => {
    if (e.button === 1 || e.buttons === 4) {
      e.preventDefault();
      handleCloseTab(tabId);
    }
  };

  const handleCloseTab = async (tabId: number) => {
    try {
      await chrome.tabs.remove(tabId);
      if (chrome.runtime.lastError) {
        throw new Error(chrome.runtime.lastError.message);
      }
      setPublishedTabs((prev) => prev.filter((t) => t.tab.id !== tabId));
      publishedTabsRef.current = publishedTabsRef.current.filter((t) => t.tab.id !== tabId);
    } catch (error) {
      console.error("关闭标签页失败:", error);
      setErrors((prev) => [...prev, chrome.i18n.getMessage("errorCloseTab", [error.message || "未知错误"])]);
    }
  };

  const handleCloseAllTabs = async () => {
    try {
      const tabIds = publishedTabsRef.current.map((tab) => tab.tab.id).filter((id): id is number => id !== undefined);
      if (tabIds.length > 0) {
        await chrome.tabs.remove(tabIds);
      }
      setPublishedTabs([]);
      publishedTabsRef.current = [];
    } catch (error) {
      console.error("关闭所有标签页失败:", error);
      setErrors((prev) => [...prev, chrome.i18n.getMessage("errorCloseAllTabs", [error.message || "未知错误"])]);
    }
  };

  const handleCloseWindow = () => {
    window.close();
  };

  const clearAutoCloseTimers = () => {
    if (autoCloseTimerRef.current) {
      clearTimeout(autoCloseTimerRef.current);
      autoCloseTimerRef.current = undefined;
    }
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = undefined;
    }
  };

  const handleAutoCloseChange = async (checked: boolean) => {
    setAutoClose(checked);
    await storage.set(AUTO_CLOSE_KEY, String(checked));
    if (!checked) {
      clearAutoCloseTimers();
      setCountdown(0);
    }
  };

  const handleDelayChange = async (minutes: number) => {
    if (!Number.isFinite(minutes) || minutes < 1) return;

    const seconds = Math.round(minutes) * 60;
    setAutoCloseDelay(seconds);
    await storage.set(AUTO_CLOSE_DELAY_KEY, String(seconds));
  };

  const startAutoCloseTimer = (delaySeconds?: number) => {
    const delay = delaySeconds || autoCloseDelay;
    console.log("startAutoCloseTimer 被调用，延迟时间:", delay, "秒");
    clearAutoCloseTimers();

    console.log("设置倒计时:", delay, "秒");
    setCountdown(delay);

    countdownTimerRef.current = window.setInterval(() => {
      setCountdown((prev) => {
        if (prev <= 1) {
          if (countdownTimerRef.current) {
            clearInterval(countdownTimerRef.current);
            countdownTimerRef.current = undefined;
          }
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    autoCloseTimerRef.current = window.setTimeout(async () => {
      if (sysnCloseTabsRef.current) {
        await handleCloseAllTabs();
      }
      window.close();
    }, delay * 1000);
  };

  const handleTabUpdated = (tabId: number, _changeInfo: chrome.tabs.TabChangeInfo, tab: chrome.tabs.Tab) => {
    setPublishedTabs((prev) => prev.map((item) => (item.tab.id === tabId ? { ...item, tab } : item)));
    publishedTabsRef.current = publishedTabsRef.current.map((t) => (t.tab.id === tabId ? { ...t, tab } : t));
  };

  const handleTabRemoved = (tabId: number) => {
    setPublishedTabs((prev) => prev.filter((tab) => tab.tab.id !== tabId));
    publishedTabsRef.current = publishedTabsRef.current.filter((t) => t.tab.id !== tabId);
  };

  const handleSyncCloseTabsChange = async (checked: boolean) => {
    setSyncCloseTabs(checked);
    sysnCloseTabsRef.current = checked;
    await storage.set(SYNC_CLOSE_TABS_KEY, String(checked));
  };

  useEffect(() => {
    return () => {
      if (autoCloseTimerRef.current) {
        clearTimeout(autoCloseTimerRef.current);
      }
      if (countdownTimerRef.current) {
        clearInterval(countdownTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    Promise.all([
      storage.get(AUTO_CLOSE_KEY),
      storage.get(AUTO_CLOSE_DELAY_KEY),
      storage.get(SYNC_CLOSE_TABS_KEY),
    ]).then(([autoCloseValue, delayValue, syncCloseTabsValue]) => {
      const shouldAutoClose = autoCloseValue === undefined ? true : autoCloseValue === "true";
      const delaySeconds = delayValue === undefined ? DEFAULT_AUTO_CLOSE_DELAY : Number.parseInt(delayValue);
      const shouldSyncCloseTabs = syncCloseTabsValue === undefined ? false : syncCloseTabsValue === "true";

      console.log(
        "初始化 autoClose:",
        shouldAutoClose,
        "延迟时间:",
        delaySeconds,
        "秒",
        "syncCloseTabs:",
        shouldSyncCloseTabs,
      );
      setAutoClose(shouldAutoClose);
      setAutoCloseDelay(delaySeconds);
      setSyncCloseTabs(shouldSyncCloseTabs);
      sysnCloseTabsRef.current = shouldSyncCloseTabs;
    });
  }, []);

  const summary = summarizePublishRows(publishedTabs);

  useEffect(() => {
    if (summary.running === 0) return;
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 15_000);
    return () => {
      window.clearInterval(timer);
    };
  }, [summary.running]);

  useEffect(() => {
    clearAutoCloseTimers();
    if (!isProcessing && autoClose && summary.shouldAutoClose) {
      startAutoCloseTimer(autoCloseDelay);
    } else {
      setCountdown(0);
    }
    return () => {
      clearAutoCloseTimers();
    };
  }, [isProcessing, autoClose, autoCloseDelay, summary.shouldAutoClose]);

  const handlePublishComplete = async (response: {
    tabs?: Array<{ tab: chrome.tabs.Tab; platformInfo: SyncDataPlatform }>;
    error?: string;
  }) => {
    setIsProcessing(false);
    if (response?.error) {
      setNotice(chrome.i18n.getMessage("errorProcessContent") || response.error);
      return;
    }
    setNotice(null);

    if (response?.tabs) {
      const startedAt = Date.now();
      setNowMs(startedAt);
      const updatedTabs: PublishedTabRow[] = await Promise.all(
        response.tabs.map(async (tabInfo) => {
          const tabId = tabInfo.tab.id;
          const buffered = tabId !== undefined ? bufferedOutcomesRef.current.get(tabId) : undefined;
          const status: PublishTabStatus = buffered?.status ?? "running";
          const error = buffered?.error;
          try {
            if (tabId) {
              const updatedTab = await chrome.tabs.get(tabId);
              return {
                ...tabInfo,
                tab: updatedTab,
                status,
                error,
                startedAt,
              };
            }
            return { ...tabInfo, status, error, startedAt };
          } catch (fetchError) {
            console.error("获取标签页信息失败:", fetchError);
            return { ...tabInfo, status, error, startedAt };
          }
        }),
      );
      setPublishedTabs(updatedTabs);
      publishedTabsRef.current = updatedTabs;
    }
  };

  useEffect(() => {
    const handleTabOutcomeMessage = (
      message: {
        action?: string;
        tabId?: unknown;
        status?: unknown;
        error?: unknown;
      },
      sender: chrome.runtime.MessageSender,
    ) => {
      if (
        message?.action !== "MULTIPOST_EXTENSION_PUBLISH_TAB_OUTCOME" ||
        (message.status !== "filled" && message.status !== "needs_user" && message.status !== "failed")
      ) {
        return;
      }
      const tabId = resolveOutcomeTabId(message, sender);
      if (tabId === undefined) return;
      bufferedOutcomesRef.current.set(tabId, {
        status: message.status,
        error: typeof message.error === "string" ? message.error : undefined,
      });
      setPublishedTabs((prev) => {
        const next = applyTabOutcomeMessage(prev, bufferedOutcomesRef.current, message, sender);
        publishedTabsRef.current = next;
        return next;
      });
    };

    chrome.runtime.onMessage.addListener(handleTabOutcomeMessage);
    chrome.tabs.onUpdated.addListener(handleTabUpdated);
    chrome.tabs.onRemoved.addListener(handleTabRemoved);
    chrome.runtime.sendMessage(
      {
        action: "MULTIPOST_EXTENSION_PUBLISH_REQUEST_SYNC_DATA",
        popupContextId: new URLSearchParams(window.location.search).get("contextId"),
      },
      async (response) => {
        console.log(response);
        const data = response.syncData as SyncData;
        if (!data) return setNotice(chrome.i18n.getMessage("errorGetSyncData"));
        setTitle(getTitleFromData(data));

        let processedData = data;
        processedData.origin = data.data;

        try {
          if (data?.platforms.some((platform) => platform.name.includes("ARTICLE"))) {
            processedData = await processArticle(data);
          }

          if (data?.platforms.some((platform) => platform.name.includes("DYNAMIC"))) {
            processedData = await processDynamic(data);
          }

          if (data?.platforms.some((platform) => platform.name.includes("VIDEO"))) {
            processedData = await processVideo(data);
          }

          if (data?.platforms.some((platform) => platform.name.includes("PODCAST"))) {
            processedData = await processPodcast(data);
          }

          processedData = retainPublishTrace(data, processedData);
          setData(processedData);
          setNotice(chrome.i18n.getMessage("processingComplete"));

          console.log(processedData);

          setTimeout(async () => {
            await focusMainWindow();
            chrome.runtime.sendMessage(
              {
                action: "MULTIPOST_EXTENSION_PUBLISH_NOW",
                data: processedData,
                popupContextId: new URLSearchParams(window.location.search).get("contextId"),
              },
              handlePublishComplete,
            );
          }, 1000 * 1);
        } catch (error) {
          console.error("处理内容时出错:", error);
          setNotice(chrome.i18n.getMessage("errorProcessContent"));
          setIsProcessing(false);
        }
      },
    );

    return () => {
      chrome.runtime.onMessage.removeListener(handleTabOutcomeMessage);
      chrome.tabs.onUpdated.removeListener(handleTabUpdated);
      chrome.tabs.onRemoved.removeListener(handleTabRemoved);
    };
  }, []);

  const summaryText =
    !isProcessing && publishedTabs.length > 0
      ? summary.phase === "running"
        ? chrome.i18n.getMessage("publishSummaryRunning", [String(summary.done), String(summary.total)])
        : summary.phase === "all_filled"
          ? chrome.i18n.getMessage("publishSummaryAllFilled", [String(summary.filled)])
          : summary.phase === "filled_needs_user"
            ? chrome.i18n.getMessage("publishSummaryNeedsUser", [String(summary.filled), String(summary.needsUser)])
            : summary.needsUser > 0
              ? chrome.i18n.getMessage("publishSummaryPartialNeedsUser", [
                  String(summary.failed),
                  String(summary.filled),
                  String(summary.needsUser),
                ])
              : chrome.i18n.getMessage("publishSummaryPartial", [String(summary.failed), String(summary.filled)])
      : notice;

  const progressIndeterminate = isProcessing;
  const progressValue = isProcessing ? undefined : publishedTabs.length > 0 ? summary.progress : 100;

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-background p-4 text-foreground">
      <div className="flex w-full max-w-md flex-col gap-4 rounded-xl border bg-surface p-6">
        <div className="flex flex-col gap-1 text-center">
          <h2 className="text-xl font-semibold text-foreground">{chrome.i18n.getMessage("publishing")}</h2>
          {title && <p className="truncate text-sm text-muted">{title}</p>}
        </div>

        <ProgressBar
          value={progressValue}
          isIndeterminate={progressIndeterminate}
          aria-label={summaryText || chrome.i18n.getMessage("publishingInProgress")}
          className="w-full"
          size="sm">
          <ProgressBar.Track>
            <ProgressBar.Fill />
          </ProgressBar.Track>
        </ProgressBar>

        {summaryText && (
          <p
            className={`text-center text-sm ${
              !isProcessing && summary.phase === "partial_failure"
                ? "font-medium text-danger"
                : !isProcessing && summary.phase === "filled_needs_user"
                  ? "font-medium text-warning-soft-foreground"
                  : "text-muted"
            }`}>
            {summaryText}
          </p>
        )}

        {errors.length > 0 && (
          <div className="flex flex-col gap-2 rounded-lg bg-danger/10 p-3 text-danger">
            <p className="text-center text-xs font-medium">{chrome.i18n.getMessage("errorMessages")}</p>
            <ul className="flex flex-col gap-1 text-xs">
              {errors.map((error, index) => (
                <li key={index}>{error}</li>
              ))}
            </ul>
          </div>
        )}

        {publishedTabs.length > 0 && (
          <ul className="flex flex-col gap-2.5">
            {publishedTabs.map((tab) => (
              <li key={tab.tab.id} className="flex flex-col gap-1">
                <div className="flex items-center gap-1.5">
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    onPress={() => handleReloadTab(tab.tab.id)}
                    aria-label={chrome.i18n.getMessage("sidepanelReloadTab")}>
                    <RefreshCw className="size-4" />
                  </Button>
                  <Button
                    variant="secondary"
                    className="min-w-0 flex-1 justify-start gap-2 px-2.5 text-left"
                    onPress={() => handleTabClick(tab.tab.id)}
                    onMouseDown={(e) => handleTabMiddleClick(e, tab.tab.id)}>
                    {tab.tab.favIconUrl && (
                      <img
                        src={tab.tab.favIconUrl}
                        alt=""
                        className="size-4 shrink-0 rounded-xs"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    )}
                    <span className="truncate">{tab.tab.title || tab.tab.url}</span>
                  </Button>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="danger-soft"
                    onPress={() => handleCloseTab(tab.tab.id)}
                    aria-label={chrome.i18n.getMessage("sidepanelCloseTab")}>
                    <X className="size-4" />
                  </Button>
                </div>
                <div className="flex items-center gap-1.5 pl-9 text-xs">
                  {tab.status === "running" &&
                    (() => {
                      const elapsedMinutes = getRunningElapsedMinutes(tab.startedAt, nowMs);
                      return (
                        <>
                          <Loader2 className="size-3.5 shrink-0 animate-spin text-muted motion-reduce:animate-none" />
                          <span className="text-muted">
                            {elapsedMinutes !== null
                              ? chrome.i18n.getMessage("publishStatusRunningElapsed", [String(elapsedMinutes)])
                              : chrome.i18n.getMessage("publishStatusRunning")}
                          </span>
                        </>
                      );
                    })()}
                  {tab.status === "filled" && (
                    <>
                      <CheckCircle2 className="size-3.5 shrink-0 text-success" />
                      <span className="text-success">
                        {chrome.i18n.getMessage(
                          data?.isAutoPublish ? "publishStatusFilledAuto" : "publishStatusFilled",
                        )}
                      </span>
                    </>
                  )}
                  {tab.status === "needs_user" && (
                    <div className="flex flex-col gap-0.5 text-warning-soft-foreground">
                      <div className="flex items-center gap-1.5">
                        <AlertCircle className="size-3.5 shrink-0 text-warning-soft-foreground" />
                        <span className="font-medium">{chrome.i18n.getMessage("publishStatusNeedsUser")}</span>
                      </div>
                      {tab.error && <span className="break-words pl-5">{tab.error}</span>}
                    </div>
                  )}
                  {tab.status === "failed" && (
                    <>
                      <XCircle className="size-3.5 shrink-0 text-danger" />
                      <span className="break-words text-danger">
                        {chrome.i18n.getMessage("publishStatusFailed", [
                          tab.error || chrome.i18n.getMessage("publishErrorNoResult"),
                        ])}
                      </span>
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}

        {/* 自动关闭设置和倒计时 */}
        <div className="flex flex-col gap-3 rounded-xl bg-surface-secondary p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <Tooltip>
                <Tooltip.Trigger>
                  <Switch isSelected={autoClose} onChange={handleAutoCloseChange} size="sm" className="cursor-help">
                    <Switch.Content className="flex items-center gap-2">
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      <span className="whitespace-nowrap text-sm text-foreground">
                        {chrome.i18n.getMessage("publishAutoClose")}
                      </span>
                    </Switch.Content>
                  </Switch>
                </Tooltip.Trigger>
                <Tooltip.Content placement="top" className="max-w-xs">
                  You can set a suitable delay for different social media platforms when automating
                </Tooltip.Content>
              </Tooltip>

              {autoClose && (
                <div className="flex items-center gap-1.5">
                  <NumberField
                    aria-label={chrome.i18n.getMessage("publishAutoClose")}
                    minValue={1}
                    step={1}
                    value={Math.floor(autoCloseDelay / 60)}
                    onChange={handleDelayChange}
                    className="w-16">
                    <NumberField.Group>
                      <NumberField.Input className="px-2 py-1 text-center text-sm tabular-nums" />
                    </NumberField.Group>
                  </NumberField>
                  <span className="text-xs text-muted">min</span>
                </div>
              )}
            </div>

            {autoClose && countdown > 0 && (
              <div className="flex items-center gap-1.5">
                <span className="size-1.5 shrink-0 rounded-full bg-warning animate-pulse motion-reduce:animate-none" />
                <span className="whitespace-nowrap text-xs font-medium tabular-nums text-warning-soft-foreground">
                  {chrome.i18n.getMessage("publishAutoCloseCountdown", [countdown.toString()])}
                </span>
              </div>
            )}
          </div>

          {autoClose && summary.autoClosePausedOnFailure && (
            <p className="text-xs text-danger">{chrome.i18n.getMessage("autoClosePausedOnFailure")}</p>
          )}
          {autoClose && summary.autoClosePausedOnNeedsUser && (
            <p className="text-xs text-warning-soft-foreground">
              {chrome.i18n.getMessage("autoClosePausedOnNeedsUser")}
            </p>
          )}

          {autoClose && (
            <div className="flex items-center">
              <Tooltip>
                <Tooltip.Trigger>
                  <Switch
                    isSelected={syncCloseTabs}
                    onChange={handleSyncCloseTabsChange}
                    size="sm"
                    className="cursor-help">
                    <Switch.Content className="flex items-center gap-2">
                      <Switch.Control>
                        <Switch.Thumb />
                      </Switch.Control>
                      <span className="whitespace-nowrap text-sm text-foreground">
                        {chrome.i18n.getMessage("syncCloseTabs")}
                      </span>
                    </Switch.Content>
                  </Switch>
                </Tooltip.Trigger>
                <Tooltip.Content placement="top" className="max-w-xs">
                  When enabled, closing the publish window will also close all opened platform tabs
                </Tooltip.Content>
              </Tooltip>
            </div>
          )}
        </div>

        {!isProcessing && (
          <div className="flex justify-center gap-2 pt-2">
            <Button variant="primary" onPress={handleCloseWindow} className="flex-1">
              {chrome.i18n.getMessage("finishPublishing")}
            </Button>
            <Button
              variant="danger"
              onPress={async () => {
                await handleCloseAllTabs();
                handleCloseWindow();
              }}
              className="flex-1">
              {chrome.i18n.getMessage("finishAndCloseTabs")}
            </Button>
          </div>
        )}
      </div>

      {/* Contact us footer tip */}
      <div className="mt-6 text-center">
        <p className="text-xs text-muted">
          {chrome.i18n.getMessage("contactUsIfProblem")}
          <a
            href="https://docs.multipost.app/docs/user-guide/contact-us"
            target="_blank"
            rel="noopener noreferrer"
            className="text-accent underline underline-offset-2 transition-colors duration-fast ease-standard hover:opacity-80">
            Contact Us
          </a>
        </p>
      </div>
    </div>
  );
}
