import type { ArticleData, InjectorOutcome, SyncData } from "~sync/common";

/**
 * 知识星球文章发布(experimental,待线上验证)
 *
 * Zsxq ARTICLE DOM 发布路径实现。选择器与流程需线上回归验证。
 */
export async function ArticleZsxq(data: SyncData): Promise<InjectorOutcome> {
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

      function waitForElement(selector: string, timeout = 15000): Promise<Element> {
        return new Promise((resolve, reject) => {
          const element = document.querySelector(selector);
          if (element) {
            resolve(element);
            return;
          }

          const observer = new MutationObserver(() => {
            const found = document.querySelector(selector);
            if (found) {
              observer.disconnect();
              resolve(found);
            }
          });

          observer.observe(document.body, { childList: true, subtree: true });

          setTimeout(() => {
            observer.disconnect();
            reject(new Error(`Element with selector "${selector}" not found within ${timeout}ms`));
          }, timeout);
        });
      }

      try {
        await waitForElement('div[contenteditable="true"]');
        await sleep(1000);

        const titleInput = document.querySelector('input[placeholder="请在这里输入标题"]') as HTMLInputElement | null;
        if (titleInput) {
          titleInput.value = articleData.title?.slice(0, 60) || "";
          titleInput.dispatchEvent(new Event("input", { bubbles: true }));
          titleInput.dispatchEvent(new Event("change", { bubbles: true }));
        }

        const editor = document.querySelector('div[contenteditable="true"]') as HTMLElement | null;
        if (!editor) {
          console.debug("知识星球:未找到编辑器元素");
          return __mpFinish(true);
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
        await sleep(5000);

        const publishButton = Array.from(document.querySelectorAll("div.post.btn")).find(
          (element) => element.textContent?.trim() === "发布",
        ) as HTMLElement | undefined;
        if (publishButton && data.isAutoPublish === true) {
          publishButton.dispatchEvent(new Event("click", { bubbles: true }));
        } else if (!publishButton) {
          console.debug("知识星球:未找到发布按钮");
        }
      } catch (error) {
        console.error("知识星球文章发布出错:", error);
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
