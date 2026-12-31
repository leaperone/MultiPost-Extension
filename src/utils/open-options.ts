const FALLBACK_DASHBOARD_URL = "https://multipost.app/dashboard/publish/dynamic?mp_entry=fallback";

function openFallbackOptionsTab(): void {
  try {
    const optionsUrl = chrome.runtime.getURL("options.html");
    void chrome.tabs.create({ url: optionsUrl }).catch(() => {
      void chrome.tabs.create({ url: FALLBACK_DASHBOARD_URL }).catch(() => undefined);
    });
  } catch {
    try {
      void chrome.tabs.create({ url: FALLBACK_DASHBOARD_URL }).catch(() => undefined);
    } catch {
      // Ignore tab creation failures when browser window context is shutting down.
    }
  }
}

/**
 * Open the extension options page, falling back to a regular tab when Chrome
 * reports "Could not create an options page." (e.g. from sidepanel contexts).
 */
export function openOptionsPageSafely(): void {
  let fallbackTriggered = false;
  const triggerFallback = (): void => {
    if (fallbackTriggered) return;
    fallbackTriggered = true;
    openFallbackOptionsTab();
  };

  try {
    const maybePromise: unknown = chrome.runtime.openOptionsPage(() => {
      if (chrome.runtime.lastError) {
        triggerFallback();
      }
    });
    if (
      typeof maybePromise === "object" &&
      maybePromise !== null &&
      "catch" in maybePromise &&
      typeof (maybePromise as Promise<void>).catch === "function"
    ) {
      void (maybePromise as Promise<void>).catch(() => {
        triggerFallback();
      });
    }
  } catch {
    triggerFallback();
  }
}
