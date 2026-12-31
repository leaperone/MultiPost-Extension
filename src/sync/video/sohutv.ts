import type { InjectorOutcome, SyncData, VideoData } from "../common";

/**
 * Fill the separate tv.sohu.com creator page.
 *
 * The tv.sohu.com page is a different publisher from mp.sohu.com. It accepts
 * both short video and image-text inputs from the same page, but MultiPost's
 * video target intentionally handles only the video path here.
 */
export async function VideoSohuTv(data: SyncData): Promise<InjectorOutcome> {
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
      if (!("video" in data.data)) return __mpFinish(true);

      const videoData: VideoData = data.data;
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

      function setTextInput(element: Element, value: string): boolean {
        if (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement) {
          element.value = value;
          element.dispatchEvent(new Event("input", { bubbles: true }));
          element.dispatchEvent(new Event("change", { bubbles: true }));
          return true;
        }
        if (element instanceof HTMLElement && element.isContentEditable) {
          element.innerText = value;
          element.dispatchEvent(new Event("input", { bubbles: true }));
          return true;
        }
        return false;
      }

      async function fileFromUrl(file: { url: string; name: string; type?: string }): Promise<File | null> {
        try {
          const response = await fetch(file.url);
          if (!response.ok) {
            console.error(`搜狐视频素材读取失败：HTTP ${response.status}`);
            return null;
          }
          const blob = await response.blob();
          return new File([blob], file.name, { type: file.type || blob.type || "application/octet-stream" });
        } catch {
          const response = await fetch(file.url);
          if (!response.ok) {
            console.error(`搜狐视频素材读取失败：HTTP ${response.status}`);
            return null;
          }
          const buf = await response.arrayBuffer();
          return new File([buf], file.name, { type: file.type || "application/octet-stream" });
        }
      }

      async function dispatchFile(input: HTMLInputElement, file: File): Promise<boolean> {
        const transfer = new DataTransfer();
        transfer.items.add(file);
        if (transfer.files.length === 0) return false;
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        input.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      }

      async function uploadVideo(): Promise<boolean> {
        const __mpRun = async () => {
          if (!videoData.video) return false;
          const element = await waitForElement('input[type="file"]');
          if (!(element instanceof HTMLInputElement)) return false;
          const file = await fileFromUrl(videoData.video);
          return file ? dispatchFile(element, file) : false;
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("media_upload", __mpRun, "unknown");
        return __mpRun();
      }

      async function uploadCover(): Promise<void> {
        const __mpRun = async () => {
          const cover = videoData.horizontalCover || videoData.cover;
          if (!cover) return;
          const trigger = await waitForElement("p.pic-edit", 5000);
          if (!(trigger instanceof HTMLElement)) return;
          trigger.click();
          const input = await waitForElement("input.uploadImg", 5000);
          if (!(input instanceof HTMLInputElement)) return;
          const file = await fileFromUrl(cover);
          if (!file || !file.type.startsWith("image/")) return;
          if (await dispatchFile(input, file)) {
            await sleep(1000);
            const confirm = Array.from(document.querySelectorAll("a.btn-main")).find(
              (element) => element.textContent?.trim() === "确认",
            );
            if (confirm instanceof HTMLElement) confirm.click();
          }
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
        return __mpRun();
      }

      async function waitForCondition<T>(
        check: () => T | null | undefined | false,
        timeout = 10000,
        interval = 200,
      ): Promise<T | null> {
        const deadline = Date.now() + timeout;
        for (;;) {
          const value = check();
          if (value != null && value !== false) return value;
          if (Date.now() >= deadline) return null;
          await sleep(interval);
        }
      }

      async function selectCreationDeclaration(): Promise<void> {
        const formItem = await waitForCondition(() => {
          const labels = Array.from(document.querySelectorAll("label.form-item-label"));
          const declarationLabel = labels.find((label) => label.textContent?.includes("创作内容声明"));
          return declarationLabel?.closest(".form-item") ?? null;
        }, 10000);
        if (!formItem) return;

        const noMarkOption = Array.from(formItem.querySelectorAll<HTMLElement>(".radio_item")).find(
          (item) => item.textContent?.trim() === "无需标注",
        );
        if (!noMarkOption) return;

        const radioCircle = noMarkOption.querySelector(".download_radio");
        if (!radioCircle?.classList.contains("radio_selected")) {
          noMarkOption.click();
        }
      }

      try {
        if (!(await uploadVideo())) return __mpFinish(true);
        await sleep(1000);

        const title = await waitForElement('input[type="text"]');
        if (title) setTextInput(title, videoData.title || videoData.content.slice(0, 20));

        await waitForElement('textarea, div[contenteditable="true"]');
        const description = document.querySelector("textarea") ?? document.querySelector('div[contenteditable="true"]');
        if (description) setTextInput(description, videoData.description || videoData.content);

        const topic =
          document.querySelector('input[class="input-topic"]') ?? document.querySelector("input.input-topic");
        if (topic instanceof HTMLInputElement) {
          topic.focus();
          for (const tag of videoData.tags?.slice(0, 2) || []) {
            topic.focus();
            topic.value = tag;
            topic.dispatchEvent(new Event("input", { bubbles: true }));
            await sleep(500);
            topic.dispatchEvent(
              new KeyboardEvent("keydown", {
                bubbles: true,
                cancelable: true,
                key: "Enter",
                code: "Enter",
                keyCode: 13,
                which: 13,
              }),
            );
            await sleep(500);
          }
        }

        await uploadCover();
        await selectCreationDeclaration();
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
        console.error("搜狐视频发布按钮在等待后仍不可用");
      } catch (error) {
        console.error("搜狐视频发布失败:", error);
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
