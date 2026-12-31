import { Storage } from "@plasmohq/storage";
import { getAllAccountInfo } from "~sync/account";
import {
  // injectScriptsToTabs,
  type SyncData,
  type SyncDataPlatform,
  createTabsForPlatforms,
  getPlatformInfos,
  registerPublishProcessTelemetry,
} from "~sync/common";
import { initErrorReporter, reportError } from "../observability/error-reporter";
import QuantumEntanglementKeepAlive from "../utils/keep-alive";
import { openOptionsPageSafely } from "../utils/open-options";
import { getOnInstalledUrl } from "./install-url";
import { createPublishMessageHandler, createPublishPopupContexts } from "./publish-popup-context";
import * as publishProcessModule from "./publish-process";
import { noteTraditionalDispatch } from "./publish-process";
import {
  flushPublishProcessWrites,
  noteExtensionTabRemoved,
  publishProcessMessageHandler,
  registerTraditionalTraces,
  startExtensionProcessMaintenance,
  startPublishProcessUpload,
  traditionalHandoffResponse,
} from "./publish-process";
import { linkExtensionMessageHandler, starter } from "./services/api";
import {
  addTabsManagerMessages,
  tabsManagerHandleTabRemoved,
  tabsManagerHandleTabUpdated,
  tabsManagerMessageHandler,
} from "./services/tabs";
import { trustDomainMessageHandler } from "./services/trust-domain";

initErrorReporter("background");
registerPublishProcessTelemetry(publishProcessModule);

const storage = new Storage({
  area: "local",
});

async function initDefaultTrustedDomains() {
  const trustedDomains = await storage.get<Array<{ id: string; domain: string }>>("trustedDomains");
  if (!trustedDomains) {
    await storage.set("trustedDomains", [
      {
        id: crypto.randomUUID(),
        domain: "multipost.app",
      },
    ]);
  }
}

chrome.runtime.onInstalled.addListener((object) => {
  const url = getOnInstalledUrl(object.reason);
  if (url) chrome.tabs.create({ url });
  initDefaultTrustedDomains();
  chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
});

// Listen Message || 监听消息 || START
chrome.runtime.onMessage.addListener((request, sender, sendResponse) => {
  const handled =
    defaultMessageHandler(request, sender, sendResponse) ||
    tabsManagerMessageHandler(request, sender, sendResponse) ||
    trustDomainMessageHandler(request, sender, sendResponse) ||
    linkExtensionMessageHandler(request, sender, sendResponse) ||
    publishProcessMessageHandler(request, sender, sendResponse);
  return handled;
});
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  tabsManagerHandleTabUpdated(tabId, changeInfo, tab);
});
chrome.tabs.onRemoved.addListener((tabId) => {
  tabsManagerHandleTabRemoved(tabId);
  noteExtensionTabRemoved(tabId);
});
startExtensionProcessMaintenance();
startPublishProcessUpload();
// Listen Message || 监听消息 || END

// Message Handler || 消息处理器 || START
const popupContextKey = "multipost:publish-popup-contexts:v1";
const popupContexts = createPublishPopupContexts<SyncData>({
  load: async () => {
    const rows = await chrome.storage.local.get(popupContextKey);
    return rows[popupContextKey];
  },
  save: async (records) => {
    await chrome.storage.local.set({ [popupContextKey]: records });
  },
});
chrome.windows.onRemoved.addListener((windowId) => {
  void popupContexts
    .close(windowId)
    .then(async (records) => {
      for (const record of records) if (!record.dispatched) await noteTraditionalDispatch(record.traceIds, "abandoned");
    })
    .catch(() => undefined);
});
const publishMessageHandler = createPublishMessageHandler<
  SyncData,
  { tab: chrome.tabs.Tab; platformInfo: SyncDataPlatform }
>({
  popupContexts,
  getExtensionId: () => chrome.runtime.id,
  getExtensionUrl: (path) => chrome.runtime.getURL(path),
  createPopupWindow: (url) =>
    chrome.windows.create({
      url,
      type: "popup",
      width: 800,
      height: 600,
    }),
  focusWindow: (windowId) => chrome.windows.update(windowId, { focused: true }),
  createTabsForPlatforms,
  addTabsManagerMessages,
  registerTraditionalTraces,
  noteTraditionalDispatch,
  traditionalHandoffResponse,
  flushPublishProcessWrites,
  reportError,
});

const defaultMessageHandler = (request, sender, sendResponse) => {
  if (request.action === "MULTIPOST_EXTENSION_CHECK_SERVICE_STATUS") {
    sendResponse({
      extensionId: chrome.runtime.id,
      extensionVersion: chrome.runtime.getManifest().version,
      edition: "community",
      capabilities: ["publish.process"],
    });
    return true;
  }
  if (publishMessageHandler(request, sender, sendResponse)) {
    return true;
  }
  if (request.action === "MULTIPOST_EXTENSION_PLATFORMS") {
    getPlatformInfos()
      .then((platforms) => {
        sendResponse({ platforms });
      })
      .catch((error) => {
        sendResponse({ error: String(error instanceof Error ? error.message : error) });
      });
    return true;
  }
  if (request.action === "MULTIPOST_EXTENSION_GET_ACCOUNT_INFOS") {
    getAllAccountInfo()
      .then((accountInfo) => {
        sendResponse({ accountInfo });
      })
      .catch((error) => {
        sendResponse({ error: String(error instanceof Error ? error.message : error) });
      });
    return true;
  }
  if (request.action === "MULTIPOST_EXTENSION_OPEN_OPTIONS") {
    openOptionsPageSafely();
    sendResponse({ extensionId: chrome.runtime.id });
    return true;
  }
  if (request.action === "MULTIPOST_EXTENSION_REFRESH_ACCOUNT_INFOS") {
    chrome.windows.create({
      url: chrome.runtime.getURL("tabs/refresh-accounts.html"),
      type: "popup",
      width: 800,
      height: 600,
      focused: request.data.isFocused || false,
    });
    sendResponse({ status: "ok" });
    return true;
  }
  return false;
};
starter(1000 * 30);
// Message Handler || 消息处理器 || END

// Keep Alive || 保活机制 || START
const quantumKeepAlive = new QuantumEntanglementKeepAlive();
quantumKeepAlive.startEntanglementProcess();
// Keep Alive || 保活机制 || END
