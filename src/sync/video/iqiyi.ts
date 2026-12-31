import type { FileData, InjectorOutcome, SyncData, VideoData } from "../common";

export async function VideoIqiyi(data: SyncData): Promise<InjectorOutcome> {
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
      function waitForElement(selector: string, timeout = 60000): Promise<Element> {
        return new Promise((resolve, reject) => {
          const exist = document.querySelector(selector);
          if (exist) {
            resolve(exist);
            return;
          }
          let timer = 0;
          const observer = new MutationObserver(() => {
            const found = document.querySelector(selector);
            if (found) {
              window.clearTimeout(timer);
              observer.disconnect();
              resolve(found);
            }
          });
          observer.observe(document.body || document.documentElement, { childList: true, subtree: true });
          timer = window.setTimeout(() => {
            observer.disconnect();
            reject(new Error(`Element with selector "${selector}" not found within ${timeout}ms`));
          }, timeout);
        });
      }

      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

      function setNativeInputValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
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

      function appendHashtags(text: string, tags: string[] | undefined, maxLength: number): string {
        let result = (text || "").trim().slice(0, maxLength);
        const seen = new Set<string>();
        for (const rawTag of tags || []) {
          const normalized = rawTag.replace(/^#+/, "").replace(/\s+/g, "");
          if (!normalized || seen.has(normalized)) continue;
          seen.add(normalized);
          const hashtag = `#${normalized}`;
          const escaped = hashtag.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          if (new RegExp(`${escaped}(?=\\s|#|$)`).test(result)) continue;
          const separator = result ? (/#\S+$/.test(result) ? " " : "\n") : "";
          const candidate = `${result}${separator}${hashtag}`;
          if (candidate.length <= maxLength) {
            result = candidate;
          }
        }
        return result;
      }

      function isVisible(element: Element): boolean {
        const style = window.getComputedStyle(element);
        return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
      }

      function findVisibleElement<T extends Element>(selector: string, root: ParentNode = document): T | null {
        return (Array.from(root.querySelectorAll(selector)) as T[]).find(isVisible) ?? null;
      }

      async function injectCoverFile(input: HTMLInputElement, file: FileData): Promise<boolean> {
        if (file.type && !file.type.startsWith("image/")) return false;

        const cBuf = await (await fetch(file.url)).arrayBuffer();
        const coverFile = new File([cBuf], file.name, { type: file.type || "image/png" });
        const cdt = new DataTransfer();
        cdt.items.add(coverFile);
        input.files = cdt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        input.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      }

      async function uploadVerticalCoverImage(file: FileData): Promise<void> {
        const coverEntry = (document.querySelector("div.set-cover") ??
          document.querySelector("div.image-crop-content div.no-data-wrap div.main-edit-bar")) as HTMLElement | null;
        if (!coverEntry) return;
        coverEntry.click();
        await sleep(1000);

        const coverPanel = findVisibleElement<HTMLElement>("div.base-cover-new");
        const coverInput = (coverPanel?.querySelector(
          "div.cover-editor-wrap input[type='file'][accept='.jpg,.jpeg,.png']",
        ) ?? document.querySelector("input[type='file'][accept='.jpg,.jpeg,.png']")) as HTMLInputElement | null;
        if (!coverInput) return;

        if (!(await injectCoverFile(coverInput, file))) return;
        await sleep(3000);

        const confirmBtn =
          (coverPanel?.querySelector("div.mp-popup-btn.editor-modal-bottom button") as HTMLElement | null) ??
          Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
            (button) => button.textContent?.trim() === "完成" && !button.disabled,
          ) ??
          null;
        confirmBtn?.click();
      }

      async function uploadHorizontalCoverImage(file: FileData): Promise<void> {
        let cropPanel = findVisibleElement<HTMLElement>("div.image-crop-content");
        const cropEntry = (cropPanel?.querySelector("div.no-data-wrap div.main-edit-bar") ??
          document.querySelector("div.image-crop-content div.no-data-wrap div.main-edit-bar")) as HTMLElement | null;
        if (!cropEntry) return;
        cropEntry.click();
        await sleep(2000);

        cropPanel = findVisibleElement<HTMLElement>("div.image-crop-content") ?? cropPanel;
        const panelRoot = cropPanel?.closest("div.base-cover-new") ?? cropPanel;
        const coverInput = (cropPanel?.querySelector("input[type='file'][accept='.jpg,.jpeg,.png']") ??
          document.querySelector("input[type='file'][accept='.jpg,.jpeg,.png']")) as HTMLInputElement | null;
        if (!coverInput) return;

        if (!(await injectCoverFile(coverInput, file))) return;
        await sleep(3000);

        const doneBtn =
          Array.from(panelRoot?.querySelectorAll("button") ?? []).find(
            (button) => button.textContent?.trim() === "完成",
          ) ?? Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.trim() === "完成");
        if (doneBtn && !doneBtn.disabled) {
          doneBtn.click();
          await sleep(1000);
        }
      }

      async function publishIfAutoEnabled(): Promise<void> {
        if (data.isAutoPublish !== true) return;

        // Re-query while polling so rerenders do not leave us holding a stale button.
        const findPublishButton = () =>
          Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.includes("发布"));

        let publishButton = findPublishButton();
        for (let i = 0; i < 60; i++) {
          publishButton = findPublishButton();
          if (publishButton && publishButton.getAttribute("aria-disabled") !== "true") break;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }

        if (!publishButton) {
          console.debug('未找到"发布"按钮');
          return;
        }
        if (publishButton.getAttribute("aria-disabled") === "true") {
          console.debug("发布按钮仍不可用，跳过自动发布");
          return;
        }

        console.debug("sendButton clicked");
        publishButton.dispatchEvent(new Event("click", { bubbles: true }));
      }

      try {
        const { title, content, video, tags, cover, horizontalCover, description, original } = data.data as VideoData;
        if (!video) {
          console.error("爱奇艺：未提供视频文件");
          return __mpFinish(true);
        }

        // Upload video.
        const fileInput = (await waitForElement('input[type="file"]')) as HTMLInputElement;
        const ext = video.name.split(".").pop() || "mp4";
        const fileName = `${title}.${ext}`;
        let videoFile: File;
        try {
          const res = await fetch(video.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const blob = await res.blob();
          videoFile = new File([blob], fileName, { type: video.type || blob.type || "video/mp4" });
        } catch {
          const res = await fetch(video.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buf = await res.arrayBuffer();
          videoFile = new File([buf], fileName, { type: video.type || "video/mp4" });
        }
        const dt = new DataTransfer();
        dt.items.add(videoFile);
        fileInput.files = dt.files;
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
        fileInput.dispatchEvent(new Event("input", { bubbles: true }));

        await new Promise((resolve) => setTimeout(resolve, 3000));

        await waitForElement("textarea", 30000).catch(() => null);

        // Fill title. iQiyi caps titles at 30 characters.
        const titleInput = (document.querySelector(".catalog-desc-title-input input") ||
          document.querySelector(
            'input[type="text"][maxlength], input[placeholder*="标题"]',
          )) as HTMLInputElement | null;
        if (titleInput && title) {
          titleInput.focus();
          setNativeInputValue(titleInput, title.slice(0, 30));
        }

        // Legacy iQiyi pages expose a separate tag input; newer pages expect #hashtags inside the description.
        const tagInput = document.querySelector(
          'input[type="text"][autocomplete="off"][class*="mp-input__tag-inner"]',
        ) as HTMLInputElement | null;

        // Fill description.
        const descTextarea = (document.querySelector(".catalog-desc-textarea textarea") ||
          document.querySelector('textarea[placeholder="输入视频简介"]') ||
          findVisibleElement<HTMLTextAreaElement>("textarea") ||
          document.querySelector("textarea")) as HTMLTextAreaElement | null;
        if (descTextarea) {
          const rawDescription = description || content || "";
          const finalDescription = tagInput ? rawDescription : appendHashtags(rawDescription, tags, 450);
          descTextarea.focus();
          setNativeInputValue(descTextarea, finalDescription);
        }

        // Fill legacy tags input when present.
        if (tagInput && tags?.length) {
          for (const tag of tags.slice(0, 10)) {
            tagInput.focus();
            setNativeInputValue(tagInput, tag);
            tagInput.dispatchEvent(
              new KeyboardEvent("keydown", { bubbles: true, key: "Enter", code: "Enter", keyCode: 13 }),
            );
            tagInput.dispatchEvent(
              new KeyboardEvent("keypress", { bubbles: true, key: "Enter", code: "Enter", keyCode: 13 }),
            );
            tagInput.dispatchEvent(
              new KeyboardEvent("keyup", { bubbles: true, key: "Enter", code: "Enter", keyCode: 13 }),
            );
            await new Promise((resolve) => setTimeout(resolve, 400));
          }
        }

        // Original declaration defaults to original; explicit false switches to non-original.
        if (original === false) {
          const nonOriginalRadio = (document.querySelector(
            'input[type="radio"][value="1"][class*="el-radio__original"]',
          ) || document.querySelectorAll('input[type="radio"][class*="mp-radio__original"]')[1]) as
            | HTMLInputElement
            | null
            | undefined;
          nonOriginalRadio?.click();
        } else {
          const originalRadio = (document.querySelector(
            'input[type="radio"][value="0"][class*="el-radio__original"]',
          ) ||
            document.querySelector('input[type="radio"][value="0"][class*="mp-radio__original"]') ||
            document.querySelectorAll('input[type="radio"][class*="mp-radio__original"]')[0]) as
            | HTMLInputElement
            | null
            | undefined;
          originalRadio?.click();
        }

        // Upload vertical and horizontal covers.
        if (cover) {
          await uploadVerticalCoverImage(cover);
          await sleep(5000);
        }
        if (horizontalCover) {
          await uploadHorizontalCoverImage(horizontalCover);
        }

        await publishIfAutoEnabled();
      } catch (error) {
        console.error("爱奇艺视频发布失败:", error);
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
