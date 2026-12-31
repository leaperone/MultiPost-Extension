import type { ArticleData, InjectorOutcome, SyncData } from "~sync/common";

/**
 * 美篇/简篇文章发布(experimental,待线上验证)
 *
 * Jianpian ARTICLE DOM 路径实现。选择器与流程需线上回归验证。
 */
export async function ArticleJianpian(data: SyncData): Promise<InjectorOutcome> {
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

      async function waitForContentEditor(titleEditor: HTMLElement, timeout = 15000): Promise<HTMLElement | null> {
        const startedAt = Date.now();
        while (Date.now() - startedAt < timeout) {
          const editors = Array.from(document.querySelectorAll("div[contenteditable='true']")) as HTMLElement[];
          const editor = editors.find((element) => element !== titleEditor);
          if (editor) return editor;
          await sleep(500);
        }

        return null;
      }

      function pasteHtml(editor: HTMLElement, html: string) {
        editor.focus();
        const pasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        pasteEvent.clipboardData?.setData("text/html", html);
        editor.dispatchEvent(pasteEvent);
        editor.dispatchEvent(new Event("input", { bubbles: true }));
        editor.dispatchEvent(new Event("change", { bubbles: true }));
      }

      try {
        const titleEditor = (await waitForElement(
          "div[contenteditable='true'][data-placeholder='点击添加标题']",
        )) as HTMLElement;
        await sleep(1000);

        titleEditor.focus();
        titleEditor.innerText = articleData.title || "";
        titleEditor.dispatchEvent(new Event("input", { bubbles: true }));
        titleEditor.dispatchEvent(new Event("change", { bubbles: true }));

        if (articleData.wordFileData) {
          const response = await fetch(articleData.wordFileData.url);
          if (!response.ok) {
            console.error(`简篇 Word 文件读取失败：HTTP ${response.status}`);
            return __mpFinish(true);
          }
          const blob = await response.blob();
          const file = new File([blob], articleData.wordFileData.name, {
            type: articleData.wordFileData.type || blob.type || "application/octet-stream",
          });
          window.postMessage({ type: "JIANPIAN_UPLOAD", files: [file] }, "*");
          return __mpFinish(true);
        }

        const contentEditor = await waitForContentEditor(titleEditor);
        if (!contentEditor) {
          console.debug("美篇/简篇:未找到正文编辑器元素");
          return __mpFinish(true);
        }

        pasteHtml(contentEditor, articleData.htmlContent || "");
        await sleep(3000);

        if (data.isAutoPublish === true) {
          const publishButton = Array.from(document.querySelectorAll("button, [role='button']")).find((element) =>
            element.textContent?.includes("发布"),
          ) as HTMLElement | undefined;
          if (publishButton) {
            publishButton.dispatchEvent(new Event("click", { bubbles: true }));
          } else {
            console.debug("美篇/简篇:未找到发布按钮");
          }
        }
      } catch (error) {
        console.error("美篇/简篇文章发布出错:", error);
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
