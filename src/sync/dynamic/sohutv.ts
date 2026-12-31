import type { DynamicData, InjectorOutcome, SyncData } from "../common";

/** Fill the image-text publisher on tv.sohu.com. */
export async function DynamicSohuTv(data: SyncData): Promise<InjectorOutcome> {
  let __mpDone = false;
  let __mpLastStep = "";
  const __mpOrigInfo = typeof console.info === "function" ? console.info : undefined;
  const __mpRestoreInfo = () => {
    if (__mpOrigInfo) console.info = __mpOrigInfo;
    else (console as { info?: unknown }).info = undefined;
  };
  console.info = function (...args: unknown[]) {
    if (args[0] === "[MultiPost:step]" && typeof args[1] === "string" && args[1].trim()) {
      __mpLastStep = args[1].trim();
    }
    if (__mpOrigInfo) return __mpOrigInfo.apply(this, args as Parameters<typeof console.info>);
  };
  const __mpFinish = (ok: boolean, error?: string, needsUser?: string): InjectorOutcome => {
    const trimmedNeedsUser = ok && typeof needsUser === "string" && needsUser.trim() ? needsUser.trim() : undefined;
    if (!__mpDone) {
      __mpDone = true;
      __mpRestoreInfo();
      try {
        const rt = (
          globalThis as {
            chrome?: {
              runtime?: { sendMessage?: (message: unknown, callback?: () => void) => void; lastError?: unknown };
            };
          }
        ).chrome?.runtime;
        rt?.sendMessage?.(
          trimmedNeedsUser
            ? { action: "MULTIPOST_EXTENSION_PUBLISH_TAB_OUTCOME", status: "needs_user", error: trimmedNeedsUser }
            : { action: "MULTIPOST_EXTENSION_PUBLISH_TAB_OUTCOME", status: ok ? "filled" : "failed", error },
          () => void rt?.lastError,
        );
      } catch {}
    }
    if (trimmedNeedsUser) return { mpInjector: 1, ok: true, needsUser: trimmedNeedsUser };
    return ok ? { mpInjector: 1, ok: true } : { mpInjector: 1, ok: false, error: error ?? "" };
  };
  const __mpTimeoutOverride = (globalThis as { __mpInjectorTimeoutMs?: number }).__mpInjectorTimeoutMs;
  const __mpTimeoutMs =
    typeof __mpTimeoutOverride === "number" && Number.isFinite(__mpTimeoutOverride) && __mpTimeoutOverride > 0
      ? __mpTimeoutOverride
      : 480000;
  let __mpTimer: ReturnType<typeof setTimeout> | undefined;
  const __mpWatchdog = new Promise<InjectorOutcome>((resolve) => {
    let __mpSettingTimer = true;
    __mpTimer = setTimeout(() => {
      if (__mpSettingTimer) return;
      let step = __mpLastStep;
      if (!step) {
        const trace = (globalThis as { __mpProcessTrace?: Array<{ step?: unknown }> }).__mpProcessTrace;
        if (Array.isArray(trace) && trace.length > 0) {
          const last = trace[trace.length - 1]?.step;
          if (typeof last === "string" && last.trim()) step = last.trim();
        }
      }
      const suffix = step ? ` · 最后一步：${step}` : "";
      resolve(__mpFinish(false, `超时：脚本 8 分钟内没有完成，请到页面检查${suffix}`));
    }, __mpTimeoutMs);
    __mpSettingTimer = false;
  });
  const __mpRunBody = (async (): Promise<InjectorOutcome> => {
    try {
      if (!("videos" in data.data)) return __mpFinish(true);

      const dynamicData: DynamicData = data.data;
      const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

      function waitForElement(selector: string, timeout = 15000): Promise<Element | null> {
        return new Promise((resolve) => {
          const existing = document.querySelector(selector);
          if (existing) {
            resolve(existing);
            return;
          }
          const root = document.body || document.documentElement;
          if (!root) {
            resolve(null);
            return;
          }
          const observer = new MutationObserver(() => {
            const found = document.querySelector(selector);
            if (found) {
              clearTimeout(timer);
              observer.disconnect();
              resolve(found);
            }
          });
          const timer = setTimeout(() => {
            observer.disconnect();
            resolve(null);
          }, timeout);
          observer.observe(root, { childList: true, subtree: true });
        });
      }

      async function fileFromUrl(file: { url: string; name: string; type?: string }): Promise<File | null> {
        const response = await fetch(file.url);
        if (!response.ok) {
          console.error(`搜狐视频图片读取失败：HTTP ${response.status}`);
          return null;
        }
        const blob = await response.blob();
        return new File([blob], file.name, { type: file.type || blob.type || "image/jpeg" });
      }

      try {
        await waitForElement('span[class="title"], span.title');
        await sleep(1000);
        const tab =
          Array.from(document.querySelectorAll('span[class="title"]')).find((element) =>
            element.textContent?.trim().includes("上传图文"),
          ) ??
          Array.from(document.querySelectorAll("span.title")).find((element) =>
            element.textContent?.trim().includes("上传图文"),
          );
        if (!(tab instanceof HTMLElement)) return __mpFinish(true);
        tab.click();
        await sleep(1000);

        const inputElement = await waitForElement('input[type="file"]');
        if (!(inputElement instanceof HTMLInputElement)) return __mpFinish(true);
        const transfer = new DataTransfer();
        for (const image of dynamicData.images) {
          const file = await fileFromUrl(image);
          if (file) transfer.items.add(file);
        }
        if (transfer.files.length === 0) return __mpFinish(true);
        inputElement.files = transfer.files;
        inputElement.dispatchEvent(new Event("change", { bubbles: true }));
        inputElement.dispatchEvent(new Event("input", { bubbles: true }));
        await sleep(5000);

        const title = await waitForElement('input[type="text"]');
        if (title instanceof HTMLInputElement) {
          title.value = dynamicData.title || dynamicData.content.slice(0, 20);
          title.dispatchEvent(new Event("input", { bubbles: true }));
        }

        const editor = await waitForElement('div[contenteditable="true"]');
        if (editor instanceof HTMLElement) {
          editor.innerText = dynamicData.content;
          editor.dispatchEvent(new Event("input", { bubbles: true }));
        }

        if (!data.isAutoPublish) return __mpFinish(true);
        const publishButton = Array.from(document.querySelectorAll("button")).find((element) =>
          element.textContent?.includes("发布"),
        );
        if (!(publishButton instanceof HTMLButtonElement)) return __mpFinish(true);
        for (let attempt = 0; attempt < 120; attempt += 1) {
          if (publishButton.getAttribute("aria-disabled") !== "true" && !publishButton.disabled) {
            publishButton.click();
            return __mpFinish(true);
          }
          await sleep(1000);
        }
        console.error("搜狐视频图文发布按钮在等待后仍不可用");
      } catch (error) {
        console.error("搜狐视频图文发布失败:", error);
        throw error;
      }

      return __mpFinish(true);
    } catch (error) {
      return __mpFinish(false, String((error as Error)?.message ?? error).slice(0, 300));
    }
  })();
  try {
    return await Promise.race([__mpRunBody, __mpWatchdog]);
  } finally {
    if (__mpTimer !== undefined) clearTimeout(__mpTimer);
    __mpRestoreInfo();
  }
}
