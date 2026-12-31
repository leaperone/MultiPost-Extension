import type { ArticleData, InjectorOutcome, SyncData } from "~sync/common";

/**
 * 懂车号文章发布(experimental,待线上验证)
 *
 * Dongchedi ARTICLE DOM 发布路径实现。选择器与流程需线上回归验证。
 */
export async function ArticleDongchedi(data: SyncData): Promise<InjectorOutcome> {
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

      function findEditorIframe(): HTMLIFrameElement | null {
        const ueditorIframe = document.querySelector("iframe#ueditor_0") as HTMLIFrameElement | null;
        if (ueditorIframe) return ueditorIframe;

        const editorIframes = Array.from(document.querySelectorAll('iframe[id^="ueditor_"]')) as HTMLIFrameElement[];
        if (editorIframes.length > 0) return editorIframes[0];

        const iframeWithEditableBody = Array.from(document.querySelectorAll("iframe")).find((iframe) => {
          const body = (iframe as HTMLIFrameElement).contentDocument?.body;
          return Boolean(body?.isContentEditable || body?.className || body?.children.length);
        }) as HTMLIFrameElement | undefined;

        return iframeWithEditableBody || null;
      }

      async function uploadCover(): Promise<void> {
        const __mpRun = async () => {
          if (!articleData.cover?.url) return;

          const coverUpload = document.querySelector("div.fake-upload-trigger") as HTMLElement | null;
          if (!coverUpload) return;

          coverUpload.click();
          await sleep(1000);

          const localUpload = Array.from(document.querySelectorAll("li")).find((element) =>
            element.textContent?.includes("本地上传"),
          ) as HTMLElement | undefined;
          if (!localUpload) return;

          localUpload.click();
          await sleep(1000);

          const fileInput = document.querySelector(
            "div.xigua-upload-poster-trigger > input",
          ) as HTMLInputElement | null;
          if (!fileInput) return;

          const dataTransfer = new DataTransfer();
          const response = await fetch(articleData.cover.url);
          const arrayBuffer = await response.arrayBuffer();
          const file = new File([arrayBuffer], articleData.cover.name, { type: articleData.cover.type });
          dataTransfer.items.add(file);

          if (dataTransfer.files.length === 0) return;

          fileInput.files = dataTransfer.files;
          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));
          await sleep(3000);

          const clipButton = document.querySelector("div.clip-btn-content") as HTMLElement | null;
          if (clipButton) {
            clipButton.click();
            await sleep(1000);
          }

          const doneButton = Array.from(document.querySelectorAll("button")).find(
            (button) => button.textContent === "确定",
          );
          if (doneButton) {
            doneButton.click();
            await sleep(1000);

            const confirmButton = document.querySelector("button.m-button.red") as HTMLButtonElement | null;
            confirmButton?.click();
          }
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
        return __mpRun();
      }

      try {
        await waitForElement('div[contenteditable="true"], textarea');
        await sleep(1000);

        const titleTextarea = document.querySelector("textarea") as HTMLTextAreaElement | null;
        if (titleTextarea) {
          titleTextarea.value = articleData.title || "";
          titleTextarea.dispatchEvent(new Event("input", { bubbles: true }));
          titleTextarea.dispatchEvent(new Event("change", { bubbles: true }));
        }

        const directEditor = document.querySelector('div[contenteditable="true"]') as HTMLElement | null;
        if (!directEditor) await waitForElement("iframe");
        const editorBody = directEditor || findEditorIframe()?.contentDocument?.body;
        if (!editorBody) {
          console.debug("懂车号:未找到正文编辑器");
          return __mpFinish(true);
        }

        const htmlContent = articleData.htmlContent || "";
        editorBody.focus();
        editorBody.innerHTML = htmlContent;
        editorBody.dispatchEvent(new Event("input", { bubbles: true }));
        editorBody.dispatchEvent(new Event("change", { bubbles: true }));
        if (htmlContent.trim() && !editorBody.textContent?.trim() && !editorBody.querySelector("img")) {
          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          pasteEvent.clipboardData?.setData("text/html", htmlContent);
          editorBody.dispatchEvent(pasteEvent);
          editorBody.dispatchEvent(new Event("input", { bubbles: true }));
          editorBody.dispatchEvent(new Event("change", { bubbles: true }));
        }
        await sleep(3000);

        await uploadCover();

        const publishButton = Array.from(document.querySelectorAll("button.publish-btn")).find((button) =>
          button.textContent?.includes("预览并发布"),
        ) as HTMLButtonElement | undefined;
        if (publishButton && data.isAutoPublish === true) {
          publishButton.dispatchEvent(new Event("click", { bubbles: true }));
        } else if (!publishButton) {
          console.debug("懂车号:未找到发布按钮");
        }
      } catch (error) {
        console.error("懂车号文章发布出错:", error);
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
