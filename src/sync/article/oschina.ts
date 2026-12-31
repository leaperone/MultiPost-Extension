import type { ArticleData, FileData, InjectorOutcome, SyncData } from "../common";

export async function ArticleOSChina(data: SyncData): Promise<InjectorOutcome> {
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

      async function createFile(fileData: FileData): Promise<File | null> {
        try {
          const response = await fetch(fileData.url);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          return new File([blob], fileData.name, { type: fileData.type || blob.type || "application/octet-stream" });
        } catch {
          try {
            const response = await fetch(fileData.url);
            if (!response.ok) throw new Error(`HTTP ${response.status}`);
            const buffer = await response.arrayBuffer();
            return new File([buffer], fileData.name, { type: fileData.type || "application/octet-stream" });
          } catch (error) {
            console.warn("OSChina cover file fetch failed:", error);
            return null;
          }
        }
      }

      async function setFileInput(fileInput: HTMLInputElement, fileData: FileData): Promise<boolean> {
        const file = await createFile(fileData);
        if (!file) return false;

        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(file);
        if (dataTransfer.files.length === 0) return false;

        fileInput.files = dataTransfer.files;
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
        fileInput.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      }

      function getAccessibleIframeBody(iframe: HTMLIFrameElement): HTMLElement | null {
        try {
          return iframe.contentDocument?.body || null;
        } catch (error) {
          console.debug("OSChina iframe editor is not accessible:", error);
          return null;
        }
      }

      function getIframeEditorBody(): HTMLElement | null {
        const explicitEditorIframeSelectors = [
          'iframe[id*="ueditor"]',
          'iframe[name*="ueditor"]',
          '[class*="editor"] iframe[id*="ueditor"]',
          '[class*="editor"] iframe[name*="ueditor"]',
        ];

        for (const selector of explicitEditorIframeSelectors) {
          const iframe = document.querySelector(selector) as HTMLIFrameElement | null;
          if (!iframe) continue;
          const body = getAccessibleIframeBody(iframe);
          if (body) return body;
        }

        const editorRegionIframeSelectors = [
          '[class*="editor"] iframe',
          '[id*="editor"] iframe',
          ".editor-container iframe",
          ".editor-main iframe",
        ];

        for (const selector of editorRegionIframeSelectors) {
          const iframe = document.querySelector(selector) as HTMLIFrameElement | null;
          if (!iframe) continue;
          try {
            const iframeDocument = iframe.contentDocument;
            const body = iframeDocument?.body || null;
            const designMode = iframeDocument?.designMode?.toLowerCase();
            const writable =
              body?.isContentEditable || body?.getAttribute("contenteditable") === "true" || designMode === "on";
            if (body && writable) return body;
          } catch (error) {
            console.debug("OSChina iframe editor is not accessible:", error);
          }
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

      async function uploadCover(cover?: FileData): Promise<boolean> {
        const __mpRun = async () => {
          if (!cover) return true;
          if (!cover.url) {
            console.debug("OSChina cover data has no URL");
            return false;
          }

          const refSelector = 'input[type="file"][accept="image/*"][class="preview__input"]';
          const fallbackSelector = 'input[type="file"][class="preview__input"], input[type="file"].preview__input';
          const fileInput = (document.querySelector(refSelector) ??
            document.querySelector(fallbackSelector) ??
            (await waitForElementOptional(`${refSelector}, ${fallbackSelector}`, 3000))) as HTMLInputElement | null;
          if (!fileInput) {
            console.debug("OSChina cover upload input not found");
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

      function canAutoPublish(required: { title: boolean; body: boolean; cover: boolean }): boolean {
        const missing = [
          ["title", required.title],
          ["body", required.body],
          ["cover", required.cover],
        ].filter(([, filled]) => !filled);

        for (const [field] of missing) {
          console.error(
            `OSChina required field ${field} not filled; skipping auto-publish to avoid an incomplete article`,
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
          console.debug("OSChina publish button not found");
          if (data.isAutoPublish === true) report("submit", "failed", "submit_not_found");
          return;
        }

        if (data.isAutoPublish === true) {
          publishButton.dispatchEvent(new Event("click", { bubbles: true }));
        }
      }

      // OSChina relays inline images to its own CDN.
      async function uploadImage(file: FileData): Promise<string | null> {
        try {
          const blob = await (await fetch(file.url)).blob();
          const form = new FormData();
          form.append("file", new File([blob], file.name, { type: file.type || blob.type }));

          const resp = await fetch("https://apiv1.oschina.net/oschinapi/ai/creation/project/uploadDetail", {
            method: "POST",
            body: form,
            credentials: "include",
          });
          if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
          const json = (await resp.json()) as { result?: string };
          return json?.result || null;
        } catch (e) {
          console.warn("OSChina 图片上传失败", file.url, e);
          return null;
        }
      }

      async function rewriteImages(html: string, images: FileData[]): Promise<string> {
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, "text/html");
        const imgs = Array.from(doc.getElementsByTagName("img"));
        for (let i = 0; i < imgs.length; i++) {
          const src = imgs[i].getAttribute("src");
          if (!src) continue;
          const match = images.find((f) => f.url === src);
          if (!match) continue;
          const newUrl = await uploadImage(match);
          if (newUrl) imgs[i].setAttribute("src", newUrl);
        }
        return doc.body.innerHTML;
      }

      async function rewriteMarkdownImages(markdown: string, images: FileData[]): Promise<string> {
        const uploaded = new Map<string, string | null>();
        let result = markdown;
        for (const match of markdown.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
          const src = match[1];
          if (uploaded.has(src)) continue;
          const file = images.find((f) => f.url === src);
          const newUrl = file ? await uploadImage(file) : null;
          uploaded.set(src, newUrl);
          if (newUrl) result = result.split(src).join(newUrl);
        }
        return result;
      }

      // OSChina's rich editor no longer accepts pasted HTML reliably; switch to its Markdown editor when offered.
      async function fillMarkdownEditor(markdown: string, images: FileData[]): Promise<boolean> {
        const switchText = await waitForElementOptional("span.editor-switch-text", 5000);
        if (!switchText) return false;
        if (switchText.innerHTML.includes("切换到MD编辑器")) {
          switchText.previousElementSibling?.dispatchEvent(new Event("click", { bubbles: true }));
          await sleep(1000);
          let confirm: HTMLButtonElement | null = null;
          for (let attempt = 0; attempt < 25 && !confirm; attempt++) {
            confirm =
              Array.from(document.querySelectorAll("button > span"))
                .find((span) => span.textContent?.trim() === "确定切换")
                ?.closest("button") ?? null;
            if (!confirm) await sleep(200);
          }
          if (confirm) {
            confirm.click();
            await sleep(1000);
          }
        }
        const textarea = (await waitForElementOptional("textarea", 5000)) as HTMLTextAreaElement | null;
        if (!textarea) return false;
        const body = await rewriteMarkdownImages(markdown, images);
        textarea.focus();
        const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
        if (setValue) setValue.call(textarea, body);
        else textarea.value = body;
        dispatchInputEvents(textarea);
        return true;
      }

      try {
        const { title, htmlContent, markdownContent, images = [], cover } = data.data as ArticleData;
        const required = {
          title: false,
          body: false,
          cover: !cover,
        };

        await waitForElementOptional(
          'input[placeholder="请输入文章标题"], input[placeholder*="标题"], textarea[placeholder*="标题"], input[name="title"]',
        );

        const titleEl = queryFirstElement<HTMLInputElement | HTMLTextAreaElement>([
          'input[placeholder="请输入文章标题"]',
          'input[placeholder*="标题"]',
          'textarea[placeholder*="标题"]',
          'input[name="title"]',
        ]);
        if (titleEl && title) {
          try {
            titleEl.focus();
            titleEl.value = title;
            dispatchInputEvents(titleEl);
            required.title = true;
          } catch (error) {
            console.error("OSChina title write failed:", error);
          }
        } else {
          console.debug("OSChina title input not found");
        }

        if (markdownContent?.trim()) {
          try {
            required.body = await fillMarkdownEditor(markdownContent, images);
          } catch (error) {
            console.error("OSChina markdown body write failed:", error);
          }
        }
        const processed = required.body ? "" : await rewriteImages(htmlContent || "", images);
        const editor = required.body
          ? null
          : getIframeEditorBody() || (document.querySelector('div[contenteditable="true"]') as HTMLDivElement | null);
        if (required.body) {
          // Body already written through the Markdown editor.
        } else if (editor) {
          try {
            pasteHtml(editor, processed);
            required.body = true;
          } catch (error) {
            console.error("OSChina body write failed:", error);
          }
        } else {
          console.debug("OSChina body editor not found");
        }

        try {
          required.cover = await uploadCover(cover);
        } catch (error) {
          console.error("OSChina cover upload failed:", error);
          required.cover = false;
        }
        clickPublishIfRequested(required);
      } catch (error) {
        console.error("OSChina 文章发布失败:", error);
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
