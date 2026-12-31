import type { ArticleData, FileData, InjectorOutcome, SyncData } from "../common";

export async function ArticleDouyin(data: SyncData): Promise<InjectorOutcome> {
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
      const articleData = data.data as ArticleData;

      function sleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
      }

      function waitForElementOptional(selector: string, timeout = 15000): Promise<Element | null> {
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
              observer.disconnect();
              window.clearTimeout(timeoutId);
              resolve(found);
            }
          });

          const timeoutId = window.setTimeout(() => {
            observer.disconnect();
            resolve(null);
          }, timeout);

          observer.observe(root, { childList: true, subtree: true });
        });
      }

      function setControlValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
        const prototype =
          element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
        if (setter) {
          setter.call(element, value);
        } else {
          element.value = value;
        }
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }

      async function fetchAsFile(fileData: FileData): Promise<File | null> {
        try {
          const response = await fetch(fileData.url);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          return new File([blob], fileData.name, { type: fileData.type || blob.type || "image/jpeg" });
        } catch (error) {
          console.warn("Douyin article cover fetch failed:", error);
          return null;
        }
      }

      await waitForElementOptional(
        'input[placeholder="请输入文章标题，最多不超过30个字"], input[placeholder*="文章标题"], input',
      );

      const titleInput = (document.querySelector('input[placeholder="请输入文章标题，最多不超过30个字"]') ??
        document.querySelector('input[placeholder*="文章标题"]')) as HTMLInputElement | null;
      if (titleInput && articleData.title) {
        titleInput.focus();
        setControlValue(titleInput, articleData.title.slice(0, 30));
      }

      const digestInput = (document.querySelector(
        'input[placeholder="添加内容摘要或文章精彩部分吸引用户阅读，最多不超过30个字"]',
      ) ?? document.querySelector('input[placeholder*="内容摘要"]')) as HTMLInputElement | null;
      if (digestInput && articleData.digest) {
        digestInput.focus();
        setControlValue(digestInput, articleData.digest.slice(0, 30));
      }

      const editor = (await waitForElementOptional('div[contenteditable="true"]', 10000)) as HTMLElement | null;
      if (!editor) {
        throw new Error("未找到抖音文章正文编辑器");
      }

      editor.focus();
      const pasteEvent = new ClipboardEvent("paste", {
        bubbles: true,
        cancelable: true,
        clipboardData: new DataTransfer(),
      });
      pasteEvent.clipboardData?.setData("text/html", articleData.htmlContent || "");
      editor.dispatchEvent(pasteEvent);
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      editor.dispatchEvent(new Event("change", { bubbles: true }));

      if (articleData.cover?.url) {
        await sleep(500);
        const coverFile = await fetchAsFile(articleData.cover);
        if (coverFile) {
          window.postMessage({ type: "DOUYIN_ARTICLE_UPLOAD_COVER", files: [coverFile] }, "*");
        }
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
