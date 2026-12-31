import type { FileData, InjectorOutcome, SyncData, VideoData } from "../common";

export async function VideoToutiaohao(data: SyncData): Promise<InjectorOutcome> {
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

          observer.observe(document.body, {
            childList: true,
            subtree: true,
          });

          setTimeout(() => {
            observer.disconnect();
            reject(new Error(`Element with selector "${selector}" not found within ${timeout}ms`));
          }, timeout);
        });
      }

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
        return isLandscape ? (horizontalCover ?? cover ?? verticalCover) : (verticalCover ?? cover ?? horizontalCover);
      }

      function setNativeValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
        const prototype =
          element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
        if (setter) setter.call(element, value);
        else element.value = value;
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }

      function fillControlledInput(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
        element.focus();
        if (typeof document.execCommand === "function") {
          document.execCommand("selectAll", false);
          document.execCommand("insertText", false, value);
        }
        if (element.value !== value) {
          setNativeValue(element, value);
        }
      }

      function findVideoFileInput(): HTMLInputElement | null {
        const videoInput =
          document.querySelector<HTMLInputElement>('input[type="file"][accept="video/*"]') ??
          document.querySelector<HTMLInputElement>('input[type="file"][accept*="video"]');
        if (videoInput) return videoInput;
        const allFileInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
        return (
          allFileInputs.find((input) => {
            const accept = (input.getAttribute("accept") ?? "").trim().toLowerCase();
            if (!accept) return true;
            return !/(?:^|,|\s)(?:image\/|\.(?:png|jpe?g|gif|webp|bmp|svg))/.test(accept);
          }) ?? null
        );
      }

      function waitForVideoFileInput(timeout = 10000): Promise<HTMLInputElement> {
        return new Promise((resolve, reject) => {
          const existing = findVideoFileInput();
          if (existing) {
            resolve(existing);
            return;
          }
          const root = document.body || document.documentElement;
          if (!root) {
            reject(new Error('Element with selector "input[type=file][accept*=video]" not found within 0ms'));
            return;
          }
          const observer = new MutationObserver(() => {
            const found = findVideoFileInput();
            if (found) {
              clearTimeout(timer);
              observer.disconnect();
              resolve(found);
            }
          });
          const timer = setTimeout(() => {
            observer.disconnect();
            reject(new Error(`Element with selector "input[type=file][accept*=video]" not found within ${timeout}ms`));
          }, timeout);
          observer.observe(root, { childList: true, subtree: true });
        });
      }

      async function uploadVideo(file: File): Promise<void> {
        const __mpRun = async () => {
          const fileInput = await waitForVideoFileInput();

          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(file);
          fileInput.files = dataTransfer.files;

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

      async function uploadCover(cover: FileData): Promise<void> {
        const __mpRun = async () => {
          console.log("尝试上传封面", cover);
          if (!cover.type?.includes("image/")) {
            console.log("提供的封面文件不是图片类型", cover);
            return;
          }

          const response = await fetch(cover.url);
          const arrayBuffer = await response.arrayBuffer();
          const imageFile = new File([arrayBuffer], cover.name, { type: cover.type });

          // 优先参考脚本（西瓜/头条视频上传页 div.fake-upload-trigger 流程）
          const fakeUploadTrigger = document.querySelector<HTMLElement>("div.fake-upload-trigger");
          if (fakeUploadTrigger) {
            fakeUploadTrigger.click();
            await new Promise((resolve) => setTimeout(resolve, 1000));

            const localUploadItem = Array.from(document.querySelectorAll<HTMLElement>("li")).find((el) =>
              el.textContent?.trim().includes("本地上传"),
            );
            if (!localUploadItem) return;
            localUploadItem.click();
            await new Promise((resolve) => setTimeout(resolve, 1000));

            const posterInput = document.querySelector<HTMLInputElement>("div.xigua-upload-poster-trigger > input");
            if (!posterInput) return;

            const dt = new DataTransfer();
            dt.items.add(imageFile);
            posterInput.files = dt.files;
            posterInput.dispatchEvent(new Event("change", { bubbles: true }));
            posterInput.dispatchEvent(new Event("input", { bubbles: true }));
            await new Promise((resolve) => setTimeout(resolve, 3000));

            const clipButton = document.querySelector<HTMLElement>("div.clip-btn-content");
            if (clipButton) {
              clipButton.click();
              await new Promise((resolve) => setTimeout(resolve, 1000));
            }

            const confirmButton = Array.from(document.querySelectorAll<HTMLElement>("button")).find(
              (el) => el.textContent?.trim() === "确定",
            );
            if (confirmButton) {
              confirmButton.click();
              await new Promise((resolve) => setTimeout(resolve, 1000));
              const finalRedButton = document.querySelector<HTMLElement>("button.m-button.red");
              finalRedButton?.click();
            }
            return;
          }

          // 回退到旧版 MultiPost 字节封面弹窗选择器（保留显式超时，由调用方按可选步骤捕获）
          const coverUploadContainer = await waitForElement("div.cover-container");
          console.log("封面上传容器", coverUploadContainer);

          (coverUploadContainer as HTMLElement).click();
          await new Promise((resolve) => setTimeout(resolve, 1000));

          const changeCoverButton = await waitForElement("div.byte-upload-trigger");
          (changeCoverButton as HTMLElement).click();

          await new Promise((resolve) => setTimeout(resolve, 1000));

          const fileInput = (await waitForElement('input[type="file"].byte-upload-input')) as HTMLInputElement;
          console.log("封面文件输入框", fileInput);

          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(imageFile);
          fileInput.files = dataTransfer.files;

          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));

          console.log("封面文件上传操作已触发");
          await new Promise((resolve) => setTimeout(resolve, 3000));

          const doneButton = await waitForElement("button.primary");
          console.log("完成按钮", doneButton);
          (doneButton as HTMLElement).click();
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
        return __mpRun();
      }

      try {
        const { content, description, video, title, tags, cover, horizontalCover, verticalCover } =
          data.data as VideoData;
        const bodyText = description || content || "";

        // 处理视频上传
        if (video) {
          const response = await fetch(video.url);
          const blob = await response.blob();
          const videoFile = new File([blob], video.name, { type: video.type });
          console.log(`视频文件: ${videoFile.name} ${videoFile.type} ${videoFile.size}`);

          await uploadVideo(videoFile);
          console.log("视频上传已初始化");
        }

        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 等待编辑页就绪（优先参考脚本 div.fake-upload-trigger，兼容旧版作品标题输入框）
        await waitForElement('div.fake-upload-trigger, input[placeholder*="作品标题"]');

        // 处理标题输入（如果页面存在标题输入框）
        const titleInput = document.querySelector<HTMLInputElement>('input[placeholder*="作品标题"]');
        if (titleInput) {
          titleInput.focus();
          setNativeValue(titleInput, title || bodyText.slice(0, 20));
          console.log("标题已填写:", titleInput.value);
        }

        // 填写简介（联合等待参考简介框与旧版正文编辑框，再按优先级选取；两者均缺失时显式报错）
        await waitForElement(
          'textarea[placeholder="请输入视频简介"], div.zone-container.editor-kit-container.editor.editor-comp-publish[contenteditable="true"]',
        );
        const refDescriptionTextarea = document.querySelector<HTMLTextAreaElement>(
          'textarea[placeholder="请输入视频简介"]',
        );
        const contentEditor = !refDescriptionTextarea
          ? document.querySelector<HTMLDivElement>(
              'div.zone-container.editor-kit-container.editor.editor-comp-publish[contenteditable="true"]',
            )
          : null;
        if (!refDescriptionTextarea && !contentEditor) {
          throw new Error("未找到头条号视频简介输入框");
        }

        if (refDescriptionTextarea) {
          if (bodyText) {
            fillControlledInput(refDescriptionTextarea, bodyText);
          }
        } else if (contentEditor) {
          contentEditor.focus();
          const contentPasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          contentPasteEvent.clipboardData.setData("text/plain", `${bodyText}\n\n`);
          contentEditor.dispatchEvent(contentPasteEvent);
          await new Promise((resolve) => setTimeout(resolve, 500));
        }

        // 处理标签（优先参考脚本 input.arco-input-tag-input，回退到富文本粘贴）
        if (tags && tags.length > 0) {
          const refTagInput = document.querySelector<HTMLInputElement>("input.arco-input-tag-input");
          if (refTagInput) {
            for (const tag of tags.slice(0, 10)) {
              console.log("添加标签:", tag);
              refTagInput.focus();
              setNativeValue(refTagInput, tag);
              await new Promise((resolve) => setTimeout(resolve, 1000));
              refTagInput.dispatchEvent(
                new KeyboardEvent("keydown", {
                  bubbles: true,
                  cancelable: true,
                  key: "Enter",
                  code: "Enter",
                  keyCode: 13,
                  which: 13,
                }),
              );
              await new Promise((resolve) => setTimeout(resolve, 500));
            }
          } else if (contentEditor) {
            for (const tag of tags.slice(0, 5)) {
              console.log("添加标签:", tag);
              const pasteEvent = new ClipboardEvent("paste", {
                bubbles: true,
                cancelable: true,
                clipboardData: new DataTransfer(),
              });
              pasteEvent.clipboardData.setData("text/plain", `#${tag} `);
              contentEditor.dispatchEvent(pasteEvent);
              await new Promise((resolve) => setTimeout(resolve, 500));
            }
          }
        }

        // 处理封面上传（按视频横竖屏选择；封面为可选步骤，失败仅记录告警不阻断主流程）
        const selectedCover = await pickCoverForVideo(video, cover, horizontalCover, verticalCover);
        if (selectedCover) {
          await new Promise((resolve) => setTimeout(resolve, 2000));
          await uploadCover(selectedCover).catch((error) => {
            console.warn("头条号封面上传失败（可选步骤，继续后续流程）:", error);
          });
        }

        if (bodyText) {
          const refreshedDescription = document.querySelector<HTMLTextAreaElement>(
            'textarea[placeholder="请输入视频简介"]',
          );
          if (refreshedDescription && !refreshedDescription.value.trim()) {
            fillControlledInput(refreshedDescription, bodyText);
          }
        }

        await new Promise((resolve) => setTimeout(resolve, 5000));

        // 处理自动发布（仅在 isAutoPublish 时轮询可用状态，避免阻塞手动填表）
        if (data.isAutoPublish) {
          const buttons = Array.from(document.querySelectorAll<HTMLButtonElement>("button"));
          const publishButton =
            buttons.find((button) => button.textContent?.trim() === "发布") ??
            buttons.find((button) => button.textContent?.trim().includes("发布"));

          if (publishButton) {
            for (let attempt = 0; attempt < 60; attempt++) {
              if (!publishButton.disabled && publishButton.getAttribute("aria-disabled") !== "true") {
                console.log("点击发布按钮");
                publishButton.click();
                break;
              }
              console.log("发布按钮不可用，等待...");
              await new Promise((resolve) => setTimeout(resolve, 1000));
            }
          } else {
            console.log('未找到"发布"按钮');
          }
        }
      } catch (error) {
        console.error("ToutiaohaoVideo 发布过程中出错:", error);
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
