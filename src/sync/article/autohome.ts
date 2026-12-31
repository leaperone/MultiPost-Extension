import type { ArticleData, FileData, InjectorOutcome, SyncData } from "../common";

export async function ArticleAutohome(data: SyncData): Promise<InjectorOutcome> {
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
      // Telemetry checkpoint: a no-op unless MultiPost's page probe (__mpMark) is installed.
      const report = (step: string, outcome: string, reasonCode?: string): void => {
        try {
          const mark = (globalThis as { __mpMark?: (step: string, outcome: string, reasonCode?: string) => void })
            .__mpMark;
          if (typeof mark === "function") mark(step, outcome, reasonCode);
        } catch {
          /* Telemetry must not break publishing. */
        }
      };

      function sleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
      }

      function waitForElement(selector: string, timeout = 15000): Promise<Element> {
        return new Promise((resolve, reject) => {
          const exist = document.querySelector(selector);
          if (exist) {
            resolve(exist);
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
            reject(new Error(`Element "${selector}" was not found within ${timeout}ms`));
          }, timeout);
        });
      }

      async function waitForElementOptional(selector: string, timeout = 15000): Promise<Element | null> {
        return waitForElement(selector, timeout).catch(() => null);
      }

      function dispatchInputEvents(element: HTMLElement): void {
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }

      function queryFirstElement<T extends Element>(selectors: string[]): T | null {
        for (const selector of selectors) {
          const element = document.querySelector(selector) as T | null;
          if (element) return element;
        }
        return null;
      }

      function pasteHtml(editor: HTMLElement, html: string): void {
        editor.focus();
        const paste = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        paste.clipboardData?.setData("text/html", html);
        editor.dispatchEvent(paste);
        dispatchInputEvents(editor);
      }

      async function createFile(fileData: FileData): Promise<File | null> {
        try {
          const response = await fetch(fileData.url);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          return new File([blob], fileData.name, { type: fileData.type || blob.type || "application/octet-stream" });
        } catch (error) {
          console.warn("Autohome cover file fetch failed:", error);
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

      function setCheckbox(selector: string, checked: boolean): void {
        const checkbox = document.querySelector(selector) as HTMLInputElement | null;
        if (!checkbox) {
          console.debug(`Autohome checkbox not found: ${selector}`);
          return;
        }

        if (checkbox.checked !== checked) {
          checkbox.click();
        }
      }

      async function uploadCover(cover?: FileData): Promise<boolean> {
        const __mpRun = async () => {
          if (!cover) return true;
          if (!cover.url) {
            console.debug("Autohome cover data has no URL");
            return false;
          }

          const editCoverButton = Array.from(document.querySelectorAll<HTMLElement>("span")).find(
            (span) => span.textContent === "编辑",
          );
          if (!editCoverButton) {
            console.debug("Autohome cover edit button not found");
            return false;
          }

          editCoverButton.click();
          const iframe = (await waitForElementOptional(
            "iframe[name='mofangIframe']",
            5000,
          )) as HTMLIFrameElement | null;
          const iframeDocument = iframe?.contentDocument || null;
          if (!iframeDocument) {
            console.debug("Autohome cover iframe not found");
            return false;
          }

          const fileInput = (iframeDocument.querySelector('input[accept="image/*"]') ||
            (await new Promise<HTMLInputElement | null>((resolve) => {
              const exist = iframeDocument.querySelector('input[accept="image/*"]') as HTMLInputElement | null;
              if (exist) {
                resolve(exist);
                return;
              }
              const observer = new MutationObserver(() => {
                const found = iframeDocument.querySelector('input[accept="image/*"]') as HTMLInputElement | null;
                if (found) {
                  observer.disconnect();
                  resolve(found);
                }
              });
              observer.observe(iframeDocument.body, { childList: true, subtree: true });
              setTimeout(() => {
                observer.disconnect();
                resolve(null);
              }, 5000);
            }))) as HTMLInputElement | null;
          if (!fileInput) {
            console.debug("Autohome cover upload input not found");
            return false;
          }

          const uploaded = await setFileInput(fileInput, cover);
          if (!uploaded) return false;

          await sleep(3000);
          const doneButton = Array.from(iframeDocument.querySelectorAll<HTMLElement>("span")).find(
            (span) => span.textContent === "完成制作",
          );
          if (doneButton) {
            doneButton.click();
          } else {
            console.debug("Autohome cover done button not found");
            return false;
          }

          return true;
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
        return __mpRun();
      }

      function canAutoPublish(required: { title: boolean; body: boolean; cover: boolean }): boolean {
        const missing = [
          ["title", required.title],
          ["body", required.body],
          ["cover", required.cover],
        ].filter(([, filled]) => !filled);

        for (const [field] of missing) {
          console.error(
            `Autohome required field ${field} not filled; skipping auto-publish to avoid an incomplete article`,
          );
        }

        return missing.length === 0;
      }

      function clickPublishIfRequested(required: { title: boolean; body: boolean; cover: boolean }): void {
        report(
          "text_fill",
          required.title && required.body ? "succeeded" : "failed",
          required.title && required.body ? undefined : "execution_failed",
        );
        report(
          "cover_upload",
          required.cover ? "succeeded" : "failed",
          required.cover ? undefined : "execution_failed",
        );
        if (data.isAutoPublish === true && !canAutoPublish(required)) {
          report("submit", "skipped", "validation_rejected");
          return;
        }

        const publishButton = document.querySelector(
          "div.button_publish.item.editor-btn.editor-main-btn",
        ) as HTMLElement | null;
        if (!publishButton) {
          console.debug("Autohome publish button not found");
          if (data.isAutoPublish === true) report("submit", "failed", "submit_not_found");
          return;
        }

        if (data.isAutoPublish === true) {
          publishButton.dispatchEvent(new Event("click", { bubbles: true }));
        }
      }

      // Autohome rejects GIF images inside the article body; drop them before pasting.
      function isGifUrl(value: string): boolean {
        const url = value.replace(/&amp;/g, "&").trim();
        if (!url) return false;
        try {
          const parsed = new URL(url, location.href);
          if (/\.gif$/i.test(parsed.pathname)) return true;
          return ["format", "fmt", "wx_fmt", "type"].some(
            (key) => parsed.searchParams.get(key)?.toLowerCase() === "gif",
          );
        } catch {
          return /\.gif(?:$|[?#])/i.test(url);
        }
      }

      function stripGifImages(html: string, images: ArticleData["images"]): string {
        const gifUrls = new Set(
          (images || [])
            .filter(
              (file) =>
                file.type?.toLowerCase() === "image/gif" || /\.gif$/i.test(file.name || "") || isGifUrl(file.url),
            )
            .map((file) => file.url),
        );
        const doc = new DOMParser().parseFromString(html, "text/html");
        for (const img of Array.from(doc.getElementsByTagName("img"))) {
          const src = img.getAttribute("src") || "";
          if (gifUrls.has(src) || isGifUrl(src)) img.remove();
        }
        return doc.body.innerHTML;
      }

      try {
        const articleData = data.data as ArticleData;
        const { title, htmlContent, cover } = articleData;
        const required = {
          title: false,
          body: false,
          cover: !cover,
        };

        await waitForElementOptional(
          'input[placeholder="请输入文章标题（6-30个汉字）"], input[placeholder="请输入文章标题(6-30个汉字)"], input[placeholder*="标题"], textarea[placeholder*="标题"]',
        );
        const titleEl = queryFirstElement<HTMLInputElement | HTMLTextAreaElement>([
          'input[placeholder="请输入文章标题（6-30个汉字）"]',
          'input[placeholder="请输入文章标题(6-30个汉字)"]',
          'input[placeholder*="标题"]',
          'textarea[placeholder*="标题"]',
        ]);
        if (titleEl && title) {
          try {
            titleEl.focus();
            titleEl.value = title.slice(0, 30);
            dispatchInputEvents(titleEl);
            required.title = true;
          } catch (error) {
            console.error("Autohome title write failed:", error);
          }
        } else {
          console.debug("Autohome title input not found");
        }

        const editor = document.querySelector('div[contenteditable="true"]') as HTMLDivElement | null;
        if (editor) {
          try {
            pasteHtml(editor, stripGifImages(htmlContent || "", articleData.images));
            required.body = true;
          } catch (error) {
            console.error("Autohome body write failed:", error);
          }
        } else {
          console.debug("Autohome body editor not found");
        }

        setCheckbox("input#isOriginal", articleData.original ?? true);
        const firstPublishRequested =
          (articleData as ArticleData & { isFirst?: boolean; firstPublish?: boolean }).isFirst === true ||
          (articleData as ArticleData & { isFirst?: boolean; firstPublish?: boolean }).firstPublish === true;
        // 首发与原创互斥：非原创内容绝不勾选首发，避免平台校验冲突
        if (articleData.original !== false && (articleData.original === true || firstPublishRequested)) {
          setCheckbox("input#isFirst", true);
        }
        await sleep(300);
        try {
          required.cover = await uploadCover(cover);
        } catch (error) {
          console.error("Autohome cover upload failed:", error);
          required.cover = false;
        }
        clickPublishIfRequested(required);
      } catch (error) {
        console.error("汽车之家文章发布失败:", error);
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
