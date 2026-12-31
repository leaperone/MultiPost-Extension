import { Storage } from "@plasmohq/storage";
import { reportError } from "~observability/error-reporter";
import { getPlatformInfos } from "~sync/common";

const storage = new Storage({ area: "local" });

const host = process.env.NODE_ENV === "development" ? "http://localhost:3000" : "https://multipost.app";
const PING_ERROR_THROTTLE_MS = 60 * 60 * 1000;
let lastPingErrorReportAt = 0;

function isNetworkFailure(error: unknown): boolean {
  if (error instanceof TypeError) return true;
  if (error instanceof DOMException && error.name === "AbortError") return true;
  const message = error instanceof Error ? error.message : String(error ?? "");
  return /Failed to fetch|NetworkError|Load failed|ERR_NETWORK|ERR_INTERNET_DISCONNECTED/i.test(message);
}

export const ping = async (withPlatforms = false) => {
  try {
    const apiKey = await storage.get("apiKey");
    if (!apiKey) {
      return;
    }
    const extensionClientId = (await storage.get("extensionClientId")) || "";
    const body = {
      extensionVersion: chrome.runtime.getManifest().version,
      extensionClientId,
      platformInfos: undefined,
    };
    if (withPlatforms) {
      let platformInfos = await getPlatformInfos();
      platformInfos = platformInfos.map((platform) => {
        const platformCopy = { ...platform };
        platformCopy.injectFunction = undefined;
        if (platformCopy.accountInfo) {
          platformCopy.accountInfo.extraData = undefined;
        }
        return platformCopy;
      });
      body.platformInfos = platformInfos;
    }

    const response = await fetch(`${host}/api/extension/ping`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify(body),
    });
    if (response.ok) {
      const body = await response.json();
      if (!body.success && body.error === "KEY_EXPIRED") {
        await storage.remove("apiKey");
      } else if (!body.success && body.error === "CLIENT_NOT_FOUND") {
        await storage.remove("extensionClientId");
      } else if (body.success && body.data.action === "NEW_TASK") {
        chrome.tabs.create({ url: body.data.url });
      } else if (body.success && body.data.action === "NEW_CLIENT") {
        await storage.set("extensionClientId", body.data.clientId);
      }
    }
    return null;
  } catch (error) {
    if (!isNetworkFailure(error)) {
      const now = Date.now();
      if (now - lastPingErrorReportAt >= PING_ERROR_THROTTLE_MS) {
        lastPingErrorReportAt = now;
        reportError(error, { where: "background.ping", extra: { withPlatforms } });
      }
    }
    return null;
  }
};

export const linkExtensionMessageHandler = (request, _sender, sendResponse) => {
  if (request.action === "MULTIPOST_EXTENSION_LINK_EXTENSION") {
    const params = {
      action: "MULTIPOST_EXTENSION_LINK_EXTENSION",
      apiKey: request.data.apiKey,
    };

    const encodedParams = btoa(JSON.stringify(params));

    const linkExtensionListener = (message, _authSender, authSendResponse) => {
      if (message.type === "MULTIPOST_EXTENSION_LINK_EXTENSION_CONFIRM") {
        const { confirm } = message;
        sendResponse({ confirm });
        authSendResponse("success");
        chrome.runtime.onMessage.removeListener(linkExtensionListener);
      }
    };
    chrome.runtime.onMessage.addListener(linkExtensionListener);

    // 打开信任域名确认窗口
    chrome.windows
      .create({
        url: chrome.runtime.getURL(`tabs/link-extension.html#${encodedParams}`),
        type: "popup",
        width: 800,
        height: 600,
      })
      .catch((error) => {
        chrome.runtime.onMessage.removeListener(linkExtensionListener);
        sendResponse({ confirm: false, error: String(error instanceof Error ? error.message : error) });
      });
    return true;
  }
  return false;
};

export const starter = (interval: number) => {
  void ping(true);
  setInterval(() => {
    void ping();
  }, interval);
};
