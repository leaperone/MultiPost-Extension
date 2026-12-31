import type { ArticleData, InjectorOutcome, SyncData } from "~sync/common";

/**
 * Dayuhao article publishing (experimental).
 *
 * DOM path. This still needs live validation on the target platform.
 */
export async function ArticleDaYuHao(data: SyncData): Promise<InjectorOutcome> {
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

      interface RequiredFields {
        title: boolean;
        body: boolean;
      }

      function sleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
      }

      function waitForElementOptional(selector: string, timeout = 15000): Promise<Element | null> {
        return new Promise((resolve) => {
          const element = document.querySelector(selector);
          if (element) {
            resolve(element);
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

      function dispatchInputEvents(element: HTMLElement): void {
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }

      function setControlValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
        const prototype =
          element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const valueSetter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
        if (valueSetter) {
          valueSetter.call(element, value);
        } else {
          element.value = value;
        }
        dispatchInputEvents(element);
      }

      function getIframeEditor(): { iframe: HTMLIFrameElement; body: HTMLElement } | null {
        const iframe = document.getElementById("ueditor_0") as HTMLIFrameElement | null;
        if (!iframe) return null;

        try {
          const body = iframe.contentDocument?.body || iframe.contentWindow?.document.body || null;
          return body ? { iframe, body } : null;
        } catch (error) {
          console.debug("Dayuhao iframe editor is not accessible:", error);
          return null;
        }
      }

      async function waitForCondition<T>(
        check: () => T | null | undefined | false,
        timeout = 15000,
        interval = 250,
      ): Promise<T | null> {
        const deadline = Date.now() + timeout;
        for (;;) {
          const value = check();
          if (value != null && value !== false) return value;
          if (Date.now() >= deadline) return null;
          await sleep(interval);
        }
      }

      async function clearRecoveredDraft(
        initialIframe: HTMLIFrameElement,
        initialBody: HTMLElement,
      ): Promise<HTMLElement> {
        await waitForCondition(() => {
          const recoverBox = document.querySelector<HTMLElement>("div.w-recover");
          const recoverLink = recoverBox?.querySelector("a");
          if (recoverBox && recoverLink && window.getComputedStyle(recoverBox).display !== "none") {
            return true;
          }
          const titleInput = document.querySelector<HTMLInputElement>("input#title");
          const hasTitle = Boolean(titleInput?.value?.trim());
          const hasBody =
            (initialBody.textContent || "").trim().length > 0 || initialBody.querySelector("img") !== null;
          return hasTitle || hasBody;
        }, 4000);
        await sleep(300);

        const iframe = (document.getElementById("ueditor_0") as HTMLIFrameElement | null) || initialIframe;
        const body = iframe.contentDocument?.body || initialBody;
        const hasResidualContent = (body.textContent || "").trim().length > 0 || body.querySelector("img") !== null;
        if (hasResidualContent) {
          body.focus();
          const doc = iframe.contentDocument;
          if (doc && typeof doc.execCommand === "function") {
            doc.execCommand("selectAll", false);
            doc.execCommand("delete", false);
          }
          if ((body.textContent || "").trim().length > 0 || body.querySelector("img") !== null) {
            body.innerHTML = "<p><br></p>";
          }
          dispatchInputEvents(body);
          await sleep(300);
        }
        return body;
      }

      function writeHtml(editor: HTMLElement, html: string): void {
        editor.focus();
        editor.innerHTML = html;
        dispatchInputEvents(editor);
        if (html.trim() && !editor.textContent?.trim() && !editor.querySelector("img")) {
          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          pasteEvent.clipboardData?.setData("text/html", html);
          editor.dispatchEvent(pasteEvent);
          dispatchInputEvents(editor);
        }
      }

      function canAutoPublish(required: RequiredFields): boolean {
        let canPublish = true;
        if (!required.title) {
          console.error("Dayuhao required field title not filled; skipping auto-publish");
          canPublish = false;
        }
        if (!required.body) {
          console.error("Dayuhao required field body not filled; skipping auto-publish");
          canPublish = false;
        }
        return canPublish;
      }

      function clickPublishIfRequested(required: RequiredFields): void {
        if (data.isAutoPublish !== true) return;
        if (!canAutoPublish(required)) return;

        const publishButton = document.querySelector(
          "div.button_publish.item.editor-btn.editor-main-btn",
        ) as HTMLElement | null;
        if (!publishButton) {
          console.debug("Dayuhao publish button not found");
          return;
        }

        publishButton.dispatchEvent(new Event("click", { bubbles: true }));
      }

      try {
        const required: RequiredFields = {
          title: false,
          body: false,
        };

        await waitForElementOptional("input#title");
        const iframeEditor = await waitForCondition(() => getIframeEditor(), 15000);
        const editor = iframeEditor ? await clearRecoveredDraft(iframeEditor.iframe, iframeEditor.body) : null;

        const titleInput = document.querySelector("input#title") as HTMLInputElement | null;
        const title = articleData.title?.slice(0, 35) || "";
        if (titleInput && title) {
          try {
            setControlValue(titleInput, title);
            required.title = true;
          } catch (error) {
            console.error("Dayuhao title write failed:", error);
          }
        } else {
          console.debug("Dayuhao title input not found or title is empty");
        }

        const htmlContent = articleData.htmlContent || "";
        if (editor && htmlContent) {
          try {
            writeHtml(editor, htmlContent);
            required.body = true;
          } catch (error) {
            console.error("Dayuhao body write failed:", error);
          }
        } else {
          console.debug("Dayuhao iframe body editor not found or content is empty");
        }

        const singleCoverLabel = Array.from(
          document.querySelectorAll<HTMLElement>("span.article-write-article-cover_normal-option-text"),
        ).find((element) => element.textContent?.trim() === "单封面");
        (singleCoverLabel?.previousElementSibling as HTMLElement | null)?.click();

        const opinionRadio = document.querySelector<HTMLInputElement>('input.ant-radio-input[value="个人观点"]');
        if (opinionRadio && !opinionRadio.checked) opinionRadio.click();

        clickPublishIfRequested(required);
      } catch (error) {
        console.error("Dayuhao article publish failed:", error);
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
