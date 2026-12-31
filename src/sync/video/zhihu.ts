import type { InjectorOutcome, SyncData, VideoData } from "../common";

export async function VideoZhihu(data: SyncData): Promise<InjectorOutcome> {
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
      class ZhihuVideoFillError extends Error {
        constructor(message: string) {
          super(message);
          this.name = "ZhihuVideoFillError";
        }
      }

      function waitForElement(selector: string, timeout = 10000): Promise<Element> {
        return new Promise((resolve, reject) => {
          const element = document.querySelector(selector);
          if (element) {
            resolve(element);
            return;
          }
          const observer = new MutationObserver(() => {
            const element = document.querySelector(selector);
            if (element) {
              resolve(element);
              observer.disconnect();
            }
          });
          observer.observe(document.body, { childList: true, subtree: true });
          setTimeout(() => {
            observer.disconnect();
            reject(new ZhihuVideoFillError(`元素 "${selector}" 在 ${timeout}ms 内未出现`));
          }, timeout);
        });
      }

      async function waitForElementOptional(selector: string, timeout = 10000): Promise<Element | null> {
        return waitForElement(selector, timeout).catch(() => null);
      }

      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

      async function selectVideoMark(): Promise<void> {
        const triggerButton = await waitForCondition(
          () =>
            document.querySelector<HTMLElement>('button[aria-label="选择视频标记"]') ||
            document.querySelector<HTMLElement>(".VideoUploadForm-select button"),
          10000,
        );
        if (!triggerButton) return;

        const currentSelectButton = document.querySelector(".VideoUploadForm-select button");
        if (currentSelectButton?.textContent?.includes("内容无需标注")) return;

        triggerButton.click();
        const modal = await waitForCondition(() => document.querySelector(".VideoUploadForm-videoTypeModal"), 5000);
        if (!modal) return;

        const noMarkOption = Array.from(
          modal.querySelectorAll<HTMLElement>(".VideoUploadForm-videoTypeModalOption"),
        ).find((option) => option.textContent?.trim() === "内容无需标注");
        if (noMarkOption) {
          const alreadyChecked = Boolean(noMarkOption.querySelector(".VideoUploadForm-videoTypeModalIcon svg"));
          if (!alreadyChecked) {
            noMarkOption.click();
            await sleep(200);
          }
        }

        const confirmButton = Array.from(modal.querySelectorAll<HTMLButtonElement>("button")).find(
          (button) => button.textContent?.trim() === "确认",
        );
        if (confirmButton) {
          confirmButton.click();
          await waitForCondition(() => !document.querySelector(".VideoUploadForm-videoTypeModal"), 5000);
        }
      }

      function setNativeTextareaValue(element: HTMLTextAreaElement, value: string): void {
        const valueSetter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set;
        if (valueSetter) {
          valueSetter.call(element, value);
        } else {
          element.value = value;
        }
        element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }

      function findTitleTextarea(): HTMLTextAreaElement | null {
        return (
          (document.querySelector('textarea[name="title"][placeholder="标题"]') as HTMLTextAreaElement | null) ??
          (document.querySelector('textarea[name="title"]') as HTMLTextAreaElement | null)
        );
      }

      function findDraftBodyEditor(): HTMLElement | null {
        return (
          (document.querySelector('div.public-DraftEditor-content div[data-contents="true"]') as HTMLElement | null) ??
          (document.querySelector('div[contenteditable="true"].public-DraftEditor-content') as HTMLElement | null) ??
          (document.querySelector('div.public-DraftEditor-content[contenteditable="true"]') as HTMLElement | null) ??
          (document.querySelector('div[contenteditable="true"]') as HTMLElement | null)
        );
      }

      function readBodyText(editor: HTMLElement): string {
        const nested = editor.querySelector('[data-contents="true"]') as HTMLElement | null;
        const target = nested ?? editor;
        return (target.innerText ?? target.textContent ?? "")
          .replace(/\u00a0/g, " ")
          .replace(/\r\n/g, "\n")
          .trim();
      }

      async function replaceDraftBody(editor: HTMLElement, text: string): Promise<void> {
        const expected = text.replace(/\r\n/g, "\n").trim();
        if (readBodyText(editor) === expected) return;
        editor.click();
        editor.focus();
        const selection = window.getSelection();
        if (selection) {
          const range = document.createRange();
          range.selectNodeContents(editor);
          selection.removeAllRanges();
          selection.addRange(range);
        }

        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", text);
        const pasteEvent = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData });
        editor.dispatchEvent(pasteEvent);
        if (!pasteEvent.defaultPrevented && readBodyText(editor) !== expected) {
          document.execCommand("insertText", false, text);
        }
        editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" }));
        await sleep(300);
        const currentEditor = findDraftBodyEditor() ?? editor;
        if (readBodyText(currentEditor) !== text.replace(/\r\n/g, "\n").trim()) {
          throw new ZhihuVideoFillError("正文未能写入知乎编辑器");
        }
      }

      async function fillTitleVerified(title: string): Promise<void> {
        const titleInput = findTitleTextarea();
        if (!titleInput) throw new ZhihuVideoFillError("未找到知乎视频标题输入框");
        setNativeTextareaValue(titleInput, title);
        await sleep(200);
        if (titleInput.value.trim() === title.trim()) return;

        titleInput.focus();
        titleInput.select();
        const clipboardData = new DataTransfer();
        clipboardData.setData("text/plain", title);
        titleInput.dispatchEvent(new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData }));
        await sleep(200);
        if (titleInput.value.trim() !== title.trim()) {
          throw new ZhihuVideoFillError("标题未能写入知乎控件（可能被页面重置）");
        }
      }

      function scanVideoUploadState(): { done: boolean; failed: boolean; detail: string } {
        const text = document.body.innerText;
        if (/上传失败|视频处理失败|格式不支持|无法上传/.test(text)) {
          return { done: false, failed: true, detail: "upload-failed" };
        }
        const videoEl = document.querySelector("video[src], video source[src]") as
          | HTMLVideoElement
          | HTMLSourceElement
          | null;
        const src =
          videoEl instanceof HTMLVideoElement
            ? videoEl.src || videoEl.currentSrc
            : videoEl instanceof HTMLSourceElement
              ? videoEl.src
              : "";
        if (src && !src.startsWith("blob:")) {
          return { done: true, failed: false, detail: "media-ready" };
        }
        const progressMatch = text.match(/(\d{1,3})\s*%/);
        if (progressMatch && Number.parseInt(progressMatch[1], 10) < 100) {
          return { done: false, failed: false, detail: `progress-${progressMatch[1]}` };
        }
        if (
          text.includes("上传完成") ||
          text.includes("上传成功") ||
          text.includes("转码完成") ||
          text.includes("处理完成")
        ) {
          return { done: true, failed: false, detail: "text-complete" };
        }
        return { done: false, failed: false, detail: "pending" };
      }

      async function waitForVideoUploadCompletion(timeoutMs = 180000): Promise<void> {
        const __mpRun = async () => {
          const deadline = Date.now() + timeoutMs;
          let lastDetail = "";
          while (Date.now() < deadline) {
            const state = scanVideoUploadState();
            if (state.failed) throw new ZhihuVideoFillError("知乎视频上传失败，请检查文件后重试");
            if (state.done) {
              console.info("[MultiPost:step]", "等待视频处理…");
              return;
            }
            if (state.detail !== lastDetail) {
              lastDetail = state.detail;
              console.info("[MultiPost:step]", "等待视频处理…");
            }
            await sleep(800);
          }
          throw new ZhihuVideoFillError("知乎视频上传超时");
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("media_upload", __mpRun, "succeeded");
        return __mpRun();
      }

      function isVisibleElement(el: Element | null): el is HTMLElement {
        if (!(el instanceof HTMLElement)) return false;
        const style = window.getComputedStyle(el);
        return style.display !== "none" && style.visibility !== "hidden" && el.getBoundingClientRect().width > 0;
      }

      async function uploadCover(cover: NonNullable<VideoData["cover"]>): Promise<void> {
        const __mpRun = async () => {
          const coverButton = await waitForCondition(() => {
            const buttons = Array.from(document.querySelectorAll("button, div[role='button']"));
            const namedButton = buttons.find(
              (el) =>
                isVisibleElement(el) && /^(选封面|选择视频封面|更换封面|编辑封面)$/.test((el.textContent || "").trim()),
            );
            if (namedButton && isVisibleElement(namedButton)) return namedButton;
            const legacyButton = document.querySelector("div.VideoUploadForm-imageEditButton");
            return isVisibleElement(legacyButton) ? legacyButton : null;
          }, 15000);
          if (!coverButton) throw new ZhihuVideoFillError("未找到封面编辑按钮");

          coverButton.click();
          const modalTitle = await waitForElementOptional("h3.Modal-title", 10000);
          if (!modalTitle) throw new ZhihuVideoFillError("未找到封面上传弹窗");

          const uploadTabs = document.querySelectorAll("h3.Modal-title div");
          const localUploadTab = Array.from(uploadTabs).find((tab) => (tab.textContent || "").trim() === "本地上传") as
            | HTMLElement
            | undefined;
          if (!localUploadTab) throw new ZhihuVideoFillError("未找到本地上传封面 tab");

          localUploadTab.click();
          const fileInput = await waitForCondition(() => {
            const modal = document.querySelector(".Modal-inner, .Modal-content, [role='dialog']");
            const scoped = modal?.querySelector<HTMLInputElement>('input[type="file"][accept*="image/"]');
            return (
              scoped ||
              document.querySelector<HTMLInputElement>("input[type='file'][accept='image/png,image/jpeg,image/jpg']")
            );
          }, 10000);
          if (!fileInput) throw new ZhihuVideoFillError("未找到封面上传输入框");
          if (cover.type && !cover.type.includes("image/")) {
            throw new ZhihuVideoFillError("封面文件类型不正确");
          }

          const response = await fetch(cover.url);
          const arrayBuffer = await response.arrayBuffer();
          const coverFile = new File([arrayBuffer], cover.name, { type: cover.type || "image/png" });
          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(coverFile);
          fileInput.files = dataTransfer.files;
          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));

          const confirmButton = await waitForCondition(() => {
            const modal = document.querySelector(".Modal-inner, .Modal-content, [role='dialog']") || document;
            return (
              Array.from(modal.querySelectorAll<HTMLButtonElement>("button")).find(
                (button) => (button.textContent || "").trim() === "确认选择" && !button.disabled,
              ) ?? null
            );
          }, 10000);
          if (!confirmButton) throw new ZhihuVideoFillError('未找到"确认选择"按钮');
          await sleep(500);
          confirmButton.click();
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
        return __mpRun();
      }

      async function addTags(tags: string[]): Promise<void> {
        const contentEditor = findDraftBodyEditor();
        if (!contentEditor) throw new ZhihuVideoFillError("未找到话题编辑器");

        for (const tag of tags.slice(0, 5)) {
          contentEditor.focus();
          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          pasteEvent.clipboardData.setData("text/plain", `#${tag}`);
          contentEditor.dispatchEvent(pasteEvent);
          await sleep(800);

          const activeSuggestion = document.querySelector("div.Menu-item.is-active") as HTMLElement | null;
          if (activeSuggestion) {
            const newTopic = activeSuggestion.querySelector("span.new-topic") as HTMLElement | null;
            if (newTopic?.textContent?.trim() === "创建新话题") {
              newTopic.click();
            } else {
              activeSuggestion.click();
            }
            await sleep(800);
          }
        }
        contentEditor.blur();
      }

      try {
        const { content, video, title, description, tags = [], cover } = data.data as VideoData;
        const bodyText = (description ?? content)?.trim();
        if (!video) throw new ZhihuVideoFillError("缺少视频文件");
        if (!title?.trim()) throw new ZhihuVideoFillError("缺少视频标题");
        if (!bodyText) throw new ZhihuVideoFillError("缺少视频简介");

        const marker = JSON.stringify([video.name, video.size, video.url]);
        if (document.documentElement.dataset.multipostZhihuVideo !== marker) {
          if (findTitleTextarea()) throw new ZhihuVideoFillError("知乎页面已有视频，请核对或清除后重试，避免重复上传");
          console.info("[MultiPost:step]", "上传视频…");
          const response = await fetch(video.url);
          if (!response.ok) throw new ZhihuVideoFillError(`视频下载失败 HTTP ${response.status}`);
          const blob = await response.blob();
          const videoFile = new File([blob], video.name, { type: video.type });
          const fileInput = await waitForElementOptional("input[type=file]");
          if (!(fileInput instanceof HTMLInputElement)) throw new ZhihuVideoFillError("未找到知乎视频上传文件输入框");
          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(videoFile);
          fileInput.files = dataTransfer.files;
          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));
          document.documentElement.dataset.multipostZhihuVideo = marker;
        }

        console.info("[MultiPost:step]", "等待视频处理…");
        await waitForVideoUploadCompletion();

        console.info("[MultiPost:step]", "填写标题和正文…");
        await fillTitleVerified(title.trim());

        const editor = findDraftBodyEditor();
        if (!editor) throw new ZhihuVideoFillError("未找到知乎视频正文编辑器");
        await replaceDraftBody(editor, bodyText);

        if (tags.length > 0) {
          await addTags(tags);
        }

        if (cover) {
          await uploadCover(cover);
        }

        try {
          await selectVideoMark();
        } catch (error) {
          console.warn("知乎视频标记选择失败，交由后续校验处理:", error);
        }

        console.info("[MultiPost:step]", "检查填充结果…");
        const titleInput = findTitleTextarea();
        if (!titleInput || titleInput.value.trim() !== title.trim()) {
          throw new ZhihuVideoFillError("标题校验失败");
        }
        if (readBodyText(findDraftBodyEditor() ?? editor) !== bodyText.replace(/\r\n/g, "\n").trim()) {
          throw new ZhihuVideoFillError("正文校验失败");
        }

        const missingLabel = Array.from(document.querySelectorAll('button,[role="button"]')).some(
          (button) => button.getClientRects().length > 0 && button.textContent?.trim() === "选择标记",
        );
        if (missingLabel) {
          if (data.isAutoPublish === true) {
            throw new ZhihuVideoFillError("内容已填好；知乎要求选择视频标记，请在页面补充后确认发布");
          }
          return __mpFinish(true, undefined, "请在知乎补充：视频标记");
        }

        if (data.isAutoPublish === true) {
          const matchingButtons = Array.from(document.querySelectorAll("button")).filter((button) =>
            /^(发布|发布视频)$/.test(button.textContent?.trim() ?? ""),
          );
          const enabledButton = matchingButtons.find(
            (button) => !button.disabled && button.getAttribute("aria-disabled") !== "true",
          );
          let publishButton: HTMLElement | undefined = enabledButton;
          if (!publishButton && matchingButtons.length === 0) {
            // 仅当页面不存在匹配的 <button> 时才回退到参考脚本的 <div>，且严格排除容器/禁用/隐藏节点
            const matchingDivs = Array.from(document.querySelectorAll<HTMLElement>("div")).filter(
              (el) =>
                el.textContent?.trim() === "发布" &&
                !el.querySelector("button") &&
                el.getClientRects().length > 0 &&
                el.getAttribute("aria-disabled") !== "true" &&
                !el.classList.contains("disabled") &&
                !el.classList.contains("is-disabled"),
            );
            publishButton =
              matchingDivs.find(
                (el) => !Array.from(el.querySelectorAll("div")).some((child) => child.textContent?.trim() === "发布"),
              ) ?? matchingDivs[matchingDivs.length - 1];
          }
          if (!publishButton) throw new ZhihuVideoFillError('未找到"发布"按钮');
          publishButton.click();
        }
      } catch (error) {
        if (error instanceof ZhihuVideoFillError) {
          console.error(error.message);
          throw error;
        }
        console.error("知乎视频发布过程中出错:", error);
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
