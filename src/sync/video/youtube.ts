import type { InjectorOutcome, SyncData, VideoData } from "../common";

export async function VideoYoutube(data: SyncData): Promise<InjectorOutcome> {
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
            console.warn(`Element with selector "${selector}" not found within ${timeout}ms`);
            resolve(null);
          }, timeout);
        });
      }

      async function uploadCover(cover: { url: string; name: string; type?: string }) {
        const __mpRun = async () => {
          console.debug("Trying to upload cover", cover);

          const coverInput = (await waitForElement(
            'input#file-loader.ytcp-thumbnail-uploader, input#file-loader[type="file"][accept*="image/"], input#file-loader[type="file"]',
            10000,
          )) as HTMLInputElement;

          if (!coverInput) {
            console.error("Could not find the thumbnail uploader input.");
            return;
          }

          if (!cover.type || !cover.type.includes("image/")) {
            console.error("Cover file is not an image or type is missing.");
            return;
          }

          const response = await fetch(cover.url);
          const arrayBuffer = await response.arrayBuffer();
          const coverFile = new File([arrayBuffer], cover.name, { type: cover.type });

          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(coverFile);

          if (dataTransfer.files.length === 0) {
            return;
          }

          coverInput.files = dataTransfer.files;
          coverInput.dispatchEvent(new Event("change", { bubbles: true }));
          coverInput.dispatchEvent(new Event("input", { bubbles: true }));
          console.debug("Cover file upload events dispatched.");
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
        return __mpRun();
      }
      try {
        const videoData = data.data as VideoData;
        const originalTitle = videoData.title;
        const displayTitle = videoData.tags?.length
          ? `${originalTitle} ${videoData.tags.map((tag) => `#${tag}`).join(" ")}`
          : originalTitle;

        // 等待上传按钮出现并点击
        const uploadIcon = await waitForElement("ytcp-icon-button#upload-icon");
        if (!uploadIcon) {
          console.error("未找到上传按钮");
          return __mpFinish(true);
        }
        await new Promise((resolve) => setTimeout(resolve, 1000));
        (uploadIcon as HTMLElement).click();
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 处理视频上传
        if (!videoData.video) {
          console.error("没有视频文件");
          return __mpFinish(true);
        }

        const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
        console.debug("fileInput", fileInput);

        if (!fileInput) {
          console.error("未找到文件输入框");
          return __mpFinish(true);
        }

        const response = await fetch(videoData.video.url);
        const arrayBuffer = await response.arrayBuffer();
        const extension = videoData.video.name.split(".").pop();
        const fileName = `${originalTitle}.${extension}`;
        const videoFile = new File([arrayBuffer], fileName, { type: videoData.video.type });

        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(videoFile);
        fileInput.files = dataTransfer.files;

        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
        fileInput.dispatchEvent(new Event("input", { bubbles: true }));
        console.debug("文件上传操作完成");

        // 等待标题输入框出现
        const titleArea = await waitForElement("#title-textarea");
        if (!titleArea) {
          console.error("未找到 title-textarea");
          return __mpFinish(true);
        }
        await new Promise((resolve) => setTimeout(resolve, 3000));

        // 处理标题输入
        console.debug("titleArea", titleArea);

        const titleInput = titleArea.querySelector("#textbox") as HTMLElement;
        console.debug("titleInput", titleInput);

        if (!titleInput) {
          console.error("未找到 titleInput");
          return __mpFinish(true);
        }

        // 清空并设置标题（等待后再清空一次，防止 YouTube 自动回填文件名）
        titleInput.innerHTML = "";
        await new Promise((resolve) => setTimeout(resolve, 1000));
        titleInput.innerHTML = "";
        titleInput.focus();

        const titlePasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        titlePasteEvent.clipboardData!.setData("text/plain", displayTitle || "");
        titleInput.dispatchEvent(titlePasteEvent);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        titleInput.blur();

        // 处理描述输入
        const descriptionArea = document.querySelector("#description-textarea");
        if (descriptionArea) {
          const descriptionInput = descriptionArea.querySelector("#textbox") as HTMLElement;
          console.debug("descriptionInput", descriptionInput);

          if (descriptionInput) {
            descriptionInput.focus();
            const descPasteEvent = new ClipboardEvent("paste", {
              bubbles: true,
              cancelable: true,
              clipboardData: new DataTransfer(),
            });
            descPasteEvent.clipboardData!.setData("text/plain", videoData.description || videoData.content || "");
            descriptionInput.dispatchEvent(descPasteEvent);
            await new Promise((resolve) => setTimeout(resolve, 1000));
            descriptionInput.blur();
          }
        }

        if (videoData.cover) {
          await uploadCover(videoData.cover);
        }

        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 自动发布逻辑
        const buttons = document.querySelectorAll("button");
        const publishButton = Array.from(buttons).find((button) => button.textContent === "发布");

        if (publishButton) {
          if (data.isAutoPublish) {
            console.debug("sendButton clicked");
            (publishButton as HTMLElement).click();
          }
        } else {
          console.debug("未找到'发布'按钮");
        }
      } catch (error) {
        console.error("YoutubeVideo 发布过程中出错:", error);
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
