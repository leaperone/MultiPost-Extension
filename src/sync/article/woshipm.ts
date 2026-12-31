import type { ArticleData, FileData, InjectorOutcome, SyncData } from "../common";

export async function ArticleWoshipm(data: SyncData): Promise<InjectorOutcome> {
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
            console.warn("Woshipm cover file fetch failed:", error);
            return null;
          }
        }
      }

      function getCookie(name: string): string | null {
        const prefix = `${encodeURIComponent(name)}=`;
        const cookie = document.cookie.split("; ").find((item) => item.startsWith(prefix));
        return cookie ? decodeURIComponent(cookie.slice(prefix.length)) : null;
      }

      async function uploadInlineImage(fileData: FileData): Promise<string | null> {
        const token = getCookie("__jl");
        if (!token) {
          console.debug("Woshipm inline image token not found");
          return null;
        }
        const file = await createFile(fileData);
        if (!file) return null;

        const formData = new FormData();
        formData.append("name", file.name);
        formData.append("action", "wpuf_insert_image");
        formData.append("files", file);
        const response = await fetch("https://www.woshipm.com/tensorflow/upyun/upload", {
          method: "POST",
          body: formData,
          headers: { jlstar: `Bearer ${token}` },
          credentials: "include",
        });
        if (!response.ok) throw new Error(`Woshipm inline image upload failed: HTTP ${response.status}`);
        const result = await response.json();
        return typeof result?.data?.[0]?.url === "string" ? result.data[0].url : null;
      }

      async function replaceInlineImages(html: string, files: FileData[]): Promise<string> {
        if (!html || files.length === 0) return html;
        const documentFragment = new DOMParser().parseFromString(html, "text/html");
        for (const image of Array.from(documentFragment.querySelectorAll("img[src]"))) {
          const source = image.getAttribute("src");
          const fileData = files.find((file) => file.url === source);
          if (!fileData) continue;
          try {
            const uploadedUrl = await uploadInlineImage(fileData);
            if (uploadedUrl) image.setAttribute("src", uploadedUrl);
          } catch (error) {
            console.warn("Woshipm inline image upload failed:", error);
          }
        }
        return documentFragment.body.innerHTML;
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

      function getIframeEditorBody(): HTMLElement | null {
        const iframe = document.querySelector("iframe#post_content_ifr") as HTMLIFrameElement | null;
        if (!iframe) return null;

        try {
          return iframe.contentDocument?.body || null;
        } catch (error) {
          console.debug("Woshipm iframe editor is not accessible:", error);
          return null;
        }
      }

      async function waitForIframeEditorBody(timeout = 15000): Promise<HTMLElement | null> {
        const deadline = Date.now() + timeout;
        for (;;) {
          const body = getIframeEditorBody();
          if (body) return body;
          if (Date.now() >= deadline) return null;
          await sleep(250);
        }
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

      function tickCheckbox(selector: string): void {
        const checkbox = document.querySelector(selector) as HTMLInputElement | null;
        if (!checkbox) {
          console.debug(`Woshipm checkbox not found: ${selector}`);
          return;
        }

        if (!checkbox.checked) {
          checkbox.click();
        }
      }

      async function uploadCover(cover?: FileData): Promise<boolean> {
        const __mpRun = async () => {
          if (!cover) return true;
          if (!cover.url) {
            console.debug("Woshipm cover data has no URL");
            return false;
          }

          const refSelector = 'input[type="file"][accept="image/*"][class="preview__input"]';
          const fallbackSelector = 'input[type="file"][class="preview__input"], input[type="file"].preview__input';
          const fileInput = (document.querySelector(refSelector) ??
            document.querySelector(fallbackSelector) ??
            (await waitForElementOptional(`${refSelector}, ${fallbackSelector}`, 3000))) as HTMLInputElement | null;
          if (!fileInput) {
            console.debug("Woshipm cover upload input not found");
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
            `Woshipm required field ${field} not filled; skipping auto-publish to avoid an incomplete article`,
          );
        }

        return missing.length === 0;
      }

      function clickPublishIfRequested(required: { title: boolean; body: boolean; cover: boolean }): void {
        if (data.isAutoPublish === true && !canAutoPublish(required)) {
          return;
        }

        const publishButton = document.querySelector(
          "div.button_publish.item.editor-btn.editor-main-btn",
        ) as HTMLElement | null;
        if (!publishButton) {
          console.debug("Woshipm publish button not found");
          return;
        }

        if (data.isAutoPublish === true) {
          publishButton.dispatchEvent(new Event("click", { bubbles: true }));
        }
      }

      try {
        const { title, htmlContent, cover, images } = data.data as ArticleData;
        const processedHtml = await replaceInlineImages(htmlContent || "", images || []);
        const required = {
          title: false,
          body: false,
          cover: !cover,
        };

        await waitForElementOptional('input#post_title, input[placeholder*="标题"], textarea[placeholder*="标题"]');
        const titleEl = queryFirstElement<HTMLInputElement | HTMLTextAreaElement>([
          "input#post_title",
          'input[placeholder*="标题"]',
          'textarea[placeholder*="标题"]',
        ]);
        if (titleEl && title) {
          try {
            titleEl.focus();
            titleEl.value = title.slice(0, 40);
            dispatchInputEvents(titleEl);
            required.title = true;
          } catch (error) {
            console.error("Woshipm title write failed:", error);
          }
        } else {
          console.debug("Woshipm title input not found");
        }

        const editor =
          (await waitForIframeEditorBody(15000)) ||
          (document.querySelector(
            'div[contenteditable="true"], div.w-e-text[contenteditable="true"], div.w-e-text',
          ) as HTMLDivElement | null);
        if (editor) {
          try {
            pasteHtml(editor, processedHtml);
            required.body = true;
          } catch (error) {
            console.error("Woshipm body write failed:", error);
          }
        } else {
          console.debug("Woshipm body editor not found");
        }

        tickCheckbox('input[type="checkbox"][name="copyright"]');
        tickCheckbox('input[type="checkbox"][name="copyright_other"]');
        tickCheckbox('input[type="checkbox"][name="copyright_pm"]');
        try {
          required.cover = await uploadCover(cover);
        } catch (error) {
          console.error("Woshipm cover upload failed:", error);
          required.cover = false;
        }
        clickPublishIfRequested(required);
      } catch (error) {
        console.error("人人都是产品经理文章发布失败:", error);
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
