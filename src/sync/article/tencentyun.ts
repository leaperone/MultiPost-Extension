/**
 * Tencent Cloud article publishing (experimental, needs live verification).
 *
 * This implementation keeps the DOM fill path.
 */
import type { ArticleData, FileData, InjectorOutcome, SyncData } from "~sync/common";

export async function ArticleTencentyun(data: SyncData): Promise<InjectorOutcome> {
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

      async function waitForElementOptional(selector: string, timeout = 15000): Promise<Element | null> {
        return waitForElement(selector, timeout).catch(() => null);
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
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }

      function dispatchInputEvents(element: HTMLElement): void {
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }

      function findMarkdownTextarea(): HTMLTextAreaElement | null {
        const textareas = Array.from(document.querySelectorAll("textarea")) as HTMLTextAreaElement[];
        return (
          textareas.find((textarea) => textarea.classList.contains("textarea")) ||
          textareas.find((textarea) => {
            const placeholder = textarea.placeholder || "";
            return !placeholder.includes("标题") && !placeholder.includes("摘要") && textarea.clientHeight >= 80;
          }) ||
          null
        );
      }

      async function fillFallbackEditor(content: string): Promise<boolean> {
        const editor = document.querySelector(
          '.CodeMirror-code[role="presentation"], .monaco-editor textarea, [contenteditable="true"]',
        ) as HTMLElement | HTMLTextAreaElement | null;
        if (!editor) return false;

        editor.focus();
        if (editor instanceof HTMLTextAreaElement) {
          setControlValue(editor, content);
        } else {
          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          pasteEvent.clipboardData?.setData("text/plain", content);
          editor.dispatchEvent(pasteEvent);
          editor.dispatchEvent(new Event("input", { bubbles: true }));
          editor.dispatchEvent(new Event("change", { bubbles: true }));
        }
        return true;
      }

      async function createFile(fileData: FileData): Promise<File | null> {
        try {
          const response = await fetch(fileData.url);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          return new File([blob], fileData.name, { type: fileData.type || blob.type || "application/octet-stream" });
        } catch (error) {
          console.warn("Tencent Cloud cover file fetch failed:", error);
          return null;
        }
      }

      async function setFileInput(fileInput: HTMLInputElement, fileData: FileData): Promise<boolean> {
        const file = await createFile(fileData);
        if (!file) return false;

        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(file);
        if (dataTransfer.files.length === 0) return false;

        fileInput.files = dataTransfer.files;
        dispatchInputEvents(fileInput);
        return true;
      }

      function hasCoverText(value: string): boolean {
        return /cover|poster|thumbnail|pic|封面|配图/i.test(value);
      }

      function isImageFileInput(fileInput: HTMLInputElement): boolean {
        const accept = fileInput.accept.toLowerCase();
        return !accept || accept.includes("image");
      }

      function isCoverFileInput(fileInput: HTMLInputElement): boolean {
        if (!isImageFileInput(fileInput)) return false;

        const ownText = [
          fileInput.id,
          fileInput.name,
          fileInput.className,
          fileInput.getAttribute("aria-label") || "",
          fileInput.getAttribute("title") || "",
          fileInput.getAttribute("placeholder") || "",
        ].join(" ");
        if (hasCoverText(ownText)) return true;

        let container: HTMLElement | null = fileInput.closest("label, div, section, form");
        for (let depth = 0; container && depth < 4; depth++) {
          if (hasCoverText(container.textContent || "")) return true;
          container = container.parentElement;
        }

        return false;
      }

      function findCoverFileInput(): HTMLInputElement | null {
        const fileInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
        return fileInputs.find(isCoverFileInput) || null;
      }

      async function waitForCoverFileInputOptional(timeout = 3000): Promise<HTMLInputElement | null> {
        const deadline = Date.now() + timeout;
        while (Date.now() < deadline) {
          const fileInput = findCoverFileInput();
          if (fileInput) return fileInput;
          await sleep(250);
        }
        return null;
      }

      async function uploadCover(cover?: FileData): Promise<boolean> {
        const __mpRun = async () => {
          if (!cover) return true;
          if (!cover.url) {
            console.debug("Tencent Cloud cover data has no URL");
            return false;
          }

          const fileInput = await waitForCoverFileInputOptional();
          if (!fileInput) {
            console.debug("Tencent Cloud cover upload input not found; skipping DOM cover upload");
            return false;
          }

          const uploaded = await setFileInput(fileInput, cover);
          if (uploaded) {
            await sleep(3000);
            return true;
          }
          return false;
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
        return __mpRun();
      }

      async function clickPublishButton(): Promise<void> {
        await sleep(1000);
        const buttons = Array.from(document.querySelectorAll("button, [role='button']")) as HTMLElement[];
        const publishButton = buttons.find((element) => {
          const text = element.textContent?.trim();
          return text === "发布" || text === "发布文章" || text?.includes("发布文章");
        });
        if (publishButton) {
          publishButton.dispatchEvent(new Event("click", { bubbles: true }));
        } else {
          console.debug("腾讯云:未找到发布按钮");
        }
      }

      function canAutoPublish(required: { title: boolean; body: boolean }): boolean {
        const missing = [
          ["title", required.title],
          ["body", required.body],
        ].filter(([, filled]) => !filled);

        for (const [field] of missing) {
          console.error(`Tencent Cloud required field ${field} not filled; skipping auto-publish`);
        }

        return missing.length === 0;
      }

      try {
        await waitForElementOptional('input[placeholder*="标题"], textarea[placeholder*="标题"], textarea');
        await sleep(1000);

        const required = {
          title: false,
          body: false,
        };

        const titleInput = document.querySelector('input[placeholder*="标题"], textarea[placeholder*="标题"]') as
          | HTMLInputElement
          | HTMLTextAreaElement
          | null;
        if (titleInput) {
          setControlValue(titleInput, articleData.title || "");
          required.title = !!articleData.title;
        } else {
          console.debug("腾讯云:未找到标题输入框");
        }

        const summaryInput = document.querySelector('textarea[placeholder*="摘要"], input[placeholder*="摘要"]') as
          | HTMLInputElement
          | HTMLTextAreaElement
          | null;
        if (summaryInput) {
          setControlValue(summaryInput, articleData.digest || "");
        }

        const content = articleData.markdownContent || articleData.htmlContent || "";
        const markdownTextarea = findMarkdownTextarea();
        if (markdownTextarea) {
          markdownTextarea.focus();
          setControlValue(markdownTextarea, content);
          required.body = !!content;
        } else {
          const filledFallback = await fillFallbackEditor(content);
          if (!filledFallback) {
            console.debug("腾讯云:未找到 Markdown 编辑器");
            return __mpFinish(true);
          }
          required.body = !!content;
        }

        await uploadCover(articleData.cover);

        if (data.isAutoPublish === true && canAutoPublish(required)) {
          await clickPublishButton();
        }
      } catch (error) {
        console.error("腾讯云文章发布出错:", error);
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
