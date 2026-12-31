import type { FileData, InjectorOutcome, SyncData, VideoData } from "../common";

export async function VideoKuaishou(data: SyncData): Promise<InjectorOutcome> {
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

      const {
        content,
        description,
        video,
        title,
        tags = [],
        cover,
        horizontalCover,
        verticalCover,
        scheduledPublishTime,
      } = data.data as VideoData;

      function formatDate(date: Date): string {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");
        const hours = String(date.getHours()).padStart(2, "0");
        const minutes = String(date.getMinutes()).padStart(2, "0");
        const seconds = String(date.getSeconds()).padStart(2, "0");
        return `${year}-${month}-${day} ${hours}:${minutes}:${seconds}`;
      }

      const report = (step: string, outcome: string, reasonCode?: string): void => {
        try {
          const mark = (globalThis as { __mpMark?: (step: string, outcome: string, reasonCode?: string) => void })
            .__mpMark;
          if (typeof mark === "function") mark(step, outcome, reasonCode);
        } catch {
          /* Telemetry must not break publishing. */
        }
      };

      // 辅助函数：等待元素出现
      function waitForElement(selector: string, timeout = 10000): Promise<Element> {
        return new Promise((resolve, reject) => {
          let settled = false;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const element = document.querySelector(selector);
          if (element) {
            settled = true;
            resolve(element);
            return;
          }

          const finish = (found: Element) => {
            if (settled) return;
            settled = true;
            if (timer !== undefined) clearTimeout(timer);
            observer.disconnect();
            resolve(found);
          };

          const observer = new MutationObserver(() => {
            const element = document.querySelector(selector);
            if (element) {
              finish(element);
            }
          });

          observer.observe(document.body, {
            childList: true,
            subtree: true,
          });

          timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            observer.disconnect();
            const step = selector.includes("file")
              ? "media_upload"
              : /input|textarea|editor|contenteditable/i.test(selector)
                ? "text_fill"
                : "page_open";
            report(step, "failed", "element_not_found");
            reject(new Error(`Element with selector "${selector}" not found within ${timeout}ms`));
          }, timeout);
        });
      }

      // 辅助函数：上传视频
      async function uploadVideo() {
        const __mpRun = async () => {
          await waitForElement('input[type="file"]');
          await new Promise((resolve) => setTimeout(resolve, 1000));

          if (!video) {
            console.error("没有视频文件");
            return;
          }

          const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
          if (!fileInput) {
            console.error("未找到文件输入元素");
            return;
          }

          try {
            // Support both url and blobUrl
            const videoUrl = video.url;
            const response = await fetch(videoUrl);
            if (!response.ok) {
              throw new Error(`HTTP 错误! 状态: ${response.status}`);
            }
            const buffer = await response.arrayBuffer();
            const file = new File([buffer], video.name, { type: video.type });

            const dataTransfer = new DataTransfer();
            dataTransfer.items.add(file);
            fileInput.files = dataTransfer.files;

            fileInput.dispatchEvent(new Event("change", { bubbles: true }));
            fileInput.dispatchEvent(new Event("input", { bubbles: true }));
            console.log("文件上传操作完成");
          } catch (error) {
            console.error("上传视频失败:", error);
          }
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("media_upload", __mpRun, "unknown");
        return __mpRun();
      }

      const effectiveCover = await pickCoverForVideo(video, cover, horizontalCover, verticalCover);

      // 辅助函数：上传封面
      async function uploadCover(coverFile: FileData) {
        const __mpRun = async () => {
          if (!coverFile) return;

          const coverSettingsSpan = Array.from(document.querySelectorAll("span")).find((el) =>
            el.textContent?.includes("封面设置"),
          );

          if (!coverSettingsSpan) {
            console.error('未找到 "封面设置" 按钮');
            return;
          }

          const coverUploadButton = coverSettingsSpan.parentElement?.nextElementSibling?.firstChild
            ?.firstChild as HTMLElement;
          if (!coverUploadButton) {
            console.error("未找到封面上传区域");
            return;
          }

          coverUploadButton.click();

          try {
            await waitForElement("div.ant-modal-body");
          } catch (error) {
            console.error("封面设置弹窗未出现", error);
            return;
          }
          await new Promise((resolve) => setTimeout(resolve, 3000));

          while (true) {
            const loadingSpan = Array.from(document.querySelectorAll("div.ant-modal-body span")).find(
              (el) => el.textContent === "加载中",
            );
            if (loadingSpan) {
              await new Promise((resolve) => setTimeout(resolve, 3000));
            } else {
              break;
            }
          }

          const uploadCoverDiv = Array.from(document.querySelectorAll("div.ant-modal-body div")).find(
            (el) => el.textContent === "上传封面",
          );

          if (!uploadCoverDiv) {
            console.error('未找到 "上传封面" 按钮');
            return;
          }
          (uploadCoverDiv as HTMLElement).click();

          const fileInput = (await waitForElement("div.ant-modal-body input[type='file']")) as HTMLInputElement;
          if (!fileInput) {
            console.error("未找到封面上传的 file input");
            return;
          }

          const dataTransfer = new DataTransfer();
          if (coverFile.type?.includes("image/")) {
            try {
              // Support both url and blobUrl
              const coverUrl = coverFile.url;
              const response = await fetch(coverUrl);
              if (!response.ok) {
                throw new Error(`HTTP 错误! 状态: ${response.status}`);
              }
              const buffer = await response.arrayBuffer();
              const file = new File([buffer], coverFile.name, { type: coverFile.type });
              dataTransfer.items.add(file);
            } catch (error) {
              console.error("上传封面失败:", error);
            }
          }

          if (dataTransfer.files.length === 0) {
            console.error("没有要上传的封面文件");
            return;
          }

          fileInput.files = dataTransfer.files;
          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));

          await new Promise((resolve) => setTimeout(resolve, 3000));

          const confirmButton = Array.from(document.querySelectorAll("button")).find(
            (el) => el.textContent?.trim() === "确认",
          ) as HTMLElement;

          if (confirmButton) {
            confirmButton.click();
          } else {
            console.error("未找到'确认'按钮");
          }
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
        return __mpRun();
      }

      // 上传视频
      console.info("[MultiPost:step]", "上传视频…");
      await uploadVideo();

      // 填写内容
      console.info("[MultiPost:step]", "填写标题和正文…");
      const contentEditor = (await waitForElement('div[contenteditable="true"]')) as HTMLDivElement;
      if (contentEditor) {
        // 组合标题、内容和标签（限制标签为4个）
        const limitedTags = tags.slice(0, 4);
        const bodyText = description || content || "";
        const formattedContent = `${title || ""}\n${bodyText}\n${limitedTags.map((tag) => `#${tag}`).join(" ")}`;

        // 先点击再focus
        contentEditor.click();
        await new Promise((resolve) => setTimeout(resolve, 500));
        contentEditor.focus();

        // 使用 ClipboardEvent 来粘贴内容
        const pasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        pasteEvent.clipboardData?.setData("text/plain", formattedContent);
        contentEditor.dispatchEvent(pasteEvent);
        await new Promise((resolve) => setTimeout(resolve, 1000));
        contentEditor.blur();
      }

      // 上传封面
      if (effectiveCover) {
        console.info("[MultiPost:step]", "上传封面…");
        await uploadCover(effectiveCover);
      }

      // 定时发布功能
      if (scheduledPublishTime && scheduledPublishTime > 0) {
        console.info("[MultiPost:step]", "设置定时发布…");
        const labels = document.querySelectorAll("label");
        const scheduledPublishLabel = Array.from(labels).find((el) => el.textContent?.includes("定时发布"));

        if (scheduledPublishLabel) {
          scheduledPublishLabel.click();
          await new Promise((resolve) => setTimeout(resolve, 500));

          const publishTimeInput = document.querySelector('input[placeholder="选择日期时间"]') as HTMLInputElement;
          if (publishTimeInput) {
            const publishDate = new Date(scheduledPublishTime);
            publishTimeInput.value = formatDate(publishDate);
            publishTimeInput.dispatchEvent(new Event("input", { bubbles: true }));
            publishTimeInput.dispatchEvent(new Event("change", { bubbles: true }));
            await new Promise((resolve) => setTimeout(resolve, 2000));

            const confirmLis = document.querySelectorAll("li.ant-picker-ok");
            const confirmLi = Array.from(confirmLis).find((el) => el.textContent === "确定");
            if (confirmLi) {
              const confirmButton = confirmLi.querySelector("button");
              if (confirmButton) {
                confirmButton.click();
              }
            }
          }
        }
      }

      // 等待内容更新
      console.info("[MultiPost:step]", "检查填充结果…");
      await new Promise((resolve) => setTimeout(resolve, 5000));

      // 发布按钮逻辑 - 只有在 autoPublish 为 true 时才自动点击发布
      const divElements = document.querySelectorAll("div");
      const publishButton = Array.from(divElements).find((el) => el.textContent === "发布") as HTMLElement;

      if (publishButton) {
        if (data.isAutoPublish) {
          console.info("[MultiPost:step]", "点击发布…");
          console.log("发布按钮已点击");
          publishButton.click();
        }
      } else {
        console.log('未找到"发布"按钮');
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
