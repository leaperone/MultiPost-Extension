import type { FileData, InjectorOutcome, SyncData, VideoData } from "../common";

export async function VideoTiktok(data: SyncData): Promise<InjectorOutcome> {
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

      // injectFunction is serialized by chrome.scripting.executeScript; helpers must live inside this function.
      async function probeVideoDimensionsFromUrl(
        url: string,
        timeoutMs = 10_000,
      ): Promise<{ width: number; height: number } | null> {
        return new Promise((resolve) => {
          const probe = document.createElement("video");
          probe.preload = "metadata";
          const timer = window.setTimeout(() => finish(null), timeoutMs);
          const finish = (value: { width: number; height: number } | null) => {
            window.clearTimeout(timer);
            probe.onloadedmetadata = null;
            probe.onerror = null;
            probe.removeAttribute("src");
            probe.remove();
            resolve(value);
          };
          probe.onloadedmetadata = () => {
            if (probe.videoWidth > 0 && probe.videoHeight > 0) {
              finish({ width: probe.videoWidth, height: probe.videoHeight });
            } else {
              finish(null);
            }
          };
          probe.onerror = () => finish(null);
          probe.src = url;
        });
      }

      function pickCoverByVideoAspect(
        isLandscape: boolean,
        cover?: FileData,
        horizontalCover?: FileData,
        verticalCover?: FileData,
      ): FileData | undefined {
        if (!horizontalCover && !verticalCover) return cover;
        return isLandscape ? (horizontalCover ?? cover ?? verticalCover) : (verticalCover ?? cover ?? horizontalCover);
      }

      async function pickCoverForVideo(
        video: FileData | undefined,
        cover?: FileData,
        horizontalCover?: FileData,
        verticalCover?: FileData,
      ): Promise<FileData | undefined> {
        if (!horizontalCover && !verticalCover) return cover;
        let isLandscape = false;
        if (video?.url) {
          const dims = await probeVideoDimensionsFromUrl(video.url);
          if (!dims) return cover ?? horizontalCover ?? verticalCover;
          isLandscape = dims.width > dims.height;
        }
        return pickCoverByVideoAspect(isLandscape, cover, horizontalCover, verticalCover);
      }

      function waitForElement(selector: string, timeout = 10000): Promise<Element | null> {
        return new Promise((resolve) => {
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

          observer.observe(document.body, {
            childList: true,
            subtree: true,
          });

          setTimeout(() => {
            observer.disconnect();
            resolve(null);
          }, timeout);
        });
      }

      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const COVER_SAVE_LABELS = ["保存", "儲存", "Save"];
      const VIDEO_FILE_INPUT_SELECTOR = 'input[type="file"][accept="video/*"], input[type="file"][accept*=".mp4"]';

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

      function findCoverDialog(): Element | null {
        return (
          Array.from(document.querySelectorAll('div.Dialog__content[role="dialog"]')).find((dialog) =>
            dialog.querySelector(".cover-editor-container"),
          ) || null
        );
      }

      async function uploadVideo(file: File): Promise<void> {
        const __mpRun = async () => {
          const fileInput = (await waitForElement(VIDEO_FILE_INPUT_SELECTOR)) as HTMLInputElement;
          if (!fileInput) {
            console.error("Video file input not found");
            throw new Error("Video file input not found");
          }
          await sleep(1000); // 等待1秒确保元素完全加载

          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(file);
          fileInput.files = dataTransfer.files;

          // 触发必要的事件
          const changeEvent = new Event("change", { bubbles: true });
          fileInput.dispatchEvent(changeEvent);
          const inputEvent = new Event("input", { bubbles: true });
          fileInput.dispatchEvent(inputEvent);

          console.log("视频上传事件已触发");
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("media_upload", __mpRun, "unknown");
        return __mpRun();
      }

      async function uploadCover(cover: FileData) {
        const __mpRun = async () => {
          console.log("准备上传封面:", cover);
          if (cover.type && !cover.type.includes("image/")) {
            console.log("封面文件不是图片，跳过上传");
            return;
          }

          const editContainer = (await waitForCondition(
            () => document.querySelector<HTMLElement>("div.edit-container"),
            10000,
          )) as HTMLElement | null;
          if (!editContainer) {
            console.log("未找到封面编辑容器");
            report("cover_upload", "failed", "execution_failed");
            return;
          }
          editContainer.click();

          const coverDialog = await waitForCondition(findCoverDialog, 5000);
          if (!coverDialog) {
            // Older layouts hide the upload input behind a second tab; the current dialog exposes it directly.
            await sleep(1000);
            const tabs = document.querySelectorAll("div.cover-edit-header div.cover-edit-tab");
            if (tabs.length >= 2) {
              (tabs[1] as HTMLElement).click();
              await sleep(1000);
            }
          }

          const fileInput = await waitForCondition(
            () => document.querySelector<HTMLInputElement>('input[type="file"][accept*="image/"]'),
            5000,
          );
          if (!fileInput) {
            console.log("未找到封面图片文件输入框");
            report("cover_upload", "failed", "execution_failed");
            return;
          }

          const response = await fetch(cover.url);
          const buffer = await response.arrayBuffer();
          const imageFile = new File([buffer], cover.name, { type: cover.type || "image/jpeg" });
          if (imageFile.size === 0) {
            report("cover_upload", "failed", "execution_failed");
            return;
          }

          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(imageFile);
          fileInput.files = dataTransfer.files;

          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));

          console.log("封面图片上传事件已触发");
          await sleep(3000);

          const saveButton = await waitForCondition(() => {
            const dialog = findCoverDialog();
            if (!dialog) return null;
            return (
              Array.from(dialog.querySelectorAll<HTMLButtonElement>("button")).find(
                (button) =>
                  !button.disabled &&
                  button.getAttribute("aria-disabled") !== "true" &&
                  COVER_SAVE_LABELS.includes(button.textContent?.trim() || ""),
              ) || null
            );
          }, 10000);

          if (saveButton) {
            saveButton.click();
            await waitForCondition(() => !findCoverDialog(), 8000);
            console.log("已点击封面保存按钮");
            report("cover_upload", "succeeded");
            return;
          }

          const dialogButtons = document.querySelectorAll("div.Dialog__content button");
          const doneButtons =
            dialogButtons.length > 0 ? dialogButtons : document.querySelectorAll("div.cover-edit-footer button");
          console.log("完成按钮:", doneButtons);
          const doneButton = doneButtons[doneButtons.length - 1] as HTMLElement | undefined;
          if (doneButton) {
            doneButton.click();
            console.log("已点击完成按钮");
            report("cover_upload", "succeeded");
          } else {
            report("cover_upload", "failed", "execution_failed");
          }
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
        return __mpRun();
      }

      try {
        const {
          content,
          video,
          title,
          tags = [],
          cover,
          horizontalCover,
          verticalCover,
          description,
        } = data.data as VideoData & {
          cover?: { url: string; name: string; type: string };
          horizontalCover?: { url: string; name: string; type: string };
          verticalCover?: { url: string; name: string; type: string };
        };

        // 处理视频上传
        if (video) {
          const response = await fetch(video.url);
          const arrayBuffer = await response.arrayBuffer();
          const extension = video.name.split(".").pop();
          const fileName = `${title || "video"}.${extension}`;
          const videoFile = new File([arrayBuffer], fileName, { type: video.type });
          console.log(`视频文件: ${videoFile.name} ${videoFile.type} ${videoFile.size}`);

          await uploadVideo(videoFile);
          console.log("视频上传已初始化");
        }

        await new Promise((resolve) => setTimeout(resolve, 5000));

        // 处理内容输入
        const editor = (await waitForElement(
          'div.public-DraftEditor-content[contenteditable="true"]',
        )) as HTMLDivElement;
        report("text_fill", editor ? "succeeded" : "failed", editor ? undefined : "execution_failed");
        if (editor) {
          // 使用 ClipboardEvent 来模拟粘贴操作
          const fullContent = `${title || ""}
${description || content}
`;

          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });

          (pasteEvent.clipboardData as DataTransfer).setData("text/plain", fullContent);
          editor.dispatchEvent(pasteEvent);

          await new Promise((resolve) => setTimeout(resolve, 1000));

          // Hashtags only become real tags once a suggestion is accepted, so add them one by one.
          for (const tag of tags.slice(0, 20)) {
            editor.focus();
            const tagPaste = new ClipboardEvent("paste", {
              bubbles: true,
              cancelable: true,
              clipboardData: new DataTransfer(),
            });
            (tagPaste.clipboardData as DataTransfer).setData("text/plain", `#${tag}`);
            editor.dispatchEvent(tagPaste);
            for (let attempt = 0; attempt < 10; attempt++) {
              await new Promise((resolve) => setTimeout(resolve, 500));
              if (document.querySelectorAll("div.hashtag-suggestion-item").length > 0) break;
            }
            editor.dispatchEvent(
              new KeyboardEvent("keydown", {
                bubbles: true,
                cancelable: true,
                key: "Enter",
                code: "Enter",
                keyCode: 13,
                which: 13,
              }),
            );
            editor.dispatchEvent(new Event("change", { bubbles: true }));
            editor.dispatchEvent(new Event("input", { bubbles: true }));
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
        }

        const coverToUpload = await pickCoverForVideo(video, cover, horizontalCover, verticalCover);
        if (coverToUpload) {
          await uploadCover(coverToUpload);
        }

        // 等待内容填写完成
        await new Promise((resolve) => setTimeout(resolve, 5000));

        // 处理发布按钮
        const buttons = document.querySelectorAll("button");
        if (
          data.isAutoPublish &&
          !Array.from(buttons).some((button) => ["發佈", "发布", "Post"].includes(button.textContent?.trim() || ""))
        ) {
          report("submit", "failed", "submit_not_found");
        }
        for (const button of Array.from(buttons)) {
          if (["發佈", "发布", "Post"].includes(button.textContent?.trim() || "")) {
            if (data.isAutoPublish) {
              console.log("点击发布按钮");
              button.click();
            }
            break;
          }
        }
      } catch (error) {
        console.error("TiktokVideo 发布过程中出错:", error);
        throw error; // 向上传递错误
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
