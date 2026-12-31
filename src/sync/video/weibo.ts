import type { FileData, InjectorOutcome, SyncData, VideoData } from "../common";

export async function VideoWeibo(data: SyncData): Promise<InjectorOutcome> {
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

      const { content, description, video, title, tags, cover, horizontalCover, verticalCover } =
        data.data as VideoData;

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

      function simulateDragAndDrop(dropTarget: Element, dataTransfer: DataTransfer) {
        const dragEnter = new DragEvent("dragenter", { bubbles: true, dataTransfer });
        const dragOver = new DragEvent("dragover", { bubbles: true, dataTransfer });
        const drop = new DragEvent("drop", { bubbles: true, dataTransfer });

        dropTarget.dispatchEvent(dragEnter);
        dropTarget.dispatchEvent(dragOver);
        dropTarget.dispatchEvent(drop);
      }

      function uploadViaPageFileInput(file: File): Promise<boolean> {
        return new Promise((resolve) => {
          const requestId = crypto.randomUUID();
          let settled = false;

          const finish = (success: boolean) => {
            if (settled) return;
            settled = true;
            window.removeEventListener("message", handleResult);
            resolve(success);
          };

          const handleResult = (event: MessageEvent) => {
            if (
              event.source === window &&
              event.data?.type === "WEIBO_UPLOAD_VIDEO_RESULT" &&
              event.data?.requestId === requestId
            ) {
              finish(event.data.success === true);
            }
          };

          window.addEventListener("message", handleResult);
          window.postMessage({ type: "WEIBO_UPLOAD_VIDEO", requestId, files: [file] }, "*");
          setTimeout(() => finish(false), 8000);
        });
      }

      try {
        // 处理视频上传
        if (video) {
          await waitForElement("button[id^='video_button_upload_']");

          const response = await fetch(video.url);
          const arrayBuffer = await response.arrayBuffer();
          const videoFile = new File([arrayBuffer], video.name, { type: video.type });
          console.log(`文件: ${videoFile.name} ${videoFile.type} ${videoFile.size}`);

          const uploadedViaPageInput = await uploadViaPageFileInput(videoFile);
          if (!uploadedViaPageInput) {
            const buttons = document.querySelectorAll("button");
            const uploadVideoButton = Array.from(buttons).find((button) => button.textContent?.includes("上传视频"));

            if (!uploadVideoButton) {
              throw new Error('未找到"上传视频"按钮');
            }

            const dragArea = uploadVideoButton.parentElement?.parentElement;
            if (!dragArea) {
              throw new Error("未找到拖拽区域");
            }

            const dataTransfer = new DataTransfer();
            dataTransfer.items.add(videoFile);
            simulateDragAndDrop(dragArea, dataTransfer);
          }

          // 等待上传完成
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }

        // 等待标题输入框出现
        await waitForElement('input[placeholder="填写标题（0～30个字）"]');

        // 等待验证码消失
        while (true) {
          const geetest = document.querySelector("div.geetest_captcha.geetest_boxShow.geetest_freeze_wait");
          if (!geetest) break;
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }

        // 点击原创选项
        const radioTexts = document.querySelectorAll("span.woo-radio-text");
        const originalSpan = Array.from(radioTexts).find((span) => span.textContent === "原创");
        if (originalSpan) {
          (originalSpan as HTMLElement).click();
          await new Promise((resolve) => setTimeout(resolve, 500));
        }

        // 填写标题
        const titleInput = document.querySelector('input[placeholder="填写标题（0～30个字）"]') as HTMLInputElement;
        if (titleInput) {
          titleInput.value = title;
          titleInput.dispatchEvent(new Event("input", { bubbles: true }));
        }

        // 填写内容
        const descriptionInput = document.querySelector(
          'textarea[placeholder="有什么新鲜事想分享给大家？"]',
        ) as HTMLTextAreaElement;
        if (descriptionInput) {
          const tagsText = tags ? tags.map((tag) => `#${tag}#`).join(" ") : "";
          const bodyText = description || content || "";
          const fullContent = `${bodyText} ${tagsText}`;

          descriptionInput.focus();
          descriptionInput.value = fullContent;
          descriptionInput.dispatchEvent(new Event("input", { bubbles: true }));
          descriptionInput.dispatchEvent(new Event("change", { bubbles: true }));
        }

        async function uploadCover(coverData: { url: string; name: string; type?: string }) {
          const __mpRun = async () => {
            console.log("tryCover", coverData);
            const cropCoverLink = Array.from(document.querySelectorAll("a")).find((e) =>
              e.textContent?.includes("裁剪封面"),
            );

            console.log("a", cropCoverLink);
            if (!cropCoverLink) return;

            (cropCoverLink as HTMLElement).click();
            await new Promise((e) => setTimeout(e, 1000));

            const fileInput = document.querySelector<HTMLInputElement>(
              "input[type='file'][accept='.jpg, .jpeg, .bmp, .gif, .png']",
            );
            console.log("fileInput", fileInput);
            if (!fileInput) return;

            const dataTransfer = new DataTransfer();

            console.log("try upload file", coverData);
            if (!coverData.type || !coverData.type.includes("image/")) {
              return;
            }

            const response = await fetch(coverData.url);
            const arrayBuffer = await response.arrayBuffer();
            const imageFile = new File([arrayBuffer], coverData.name, { type: coverData.type });
            dataTransfer.items.add(imageFile);

            if (dataTransfer.files.length === 0) return;

            fileInput.files = dataTransfer.files;
            const changeEvent = new Event("change", { bubbles: true });
            fileInput.dispatchEvent(changeEvent);
            const inputEvent = new Event("input", { bubbles: true });
            fileInput.dispatchEvent(inputEvent);

            console.log("文件上传操作触发");
            await new Promise((e) => setTimeout(e, 3000));

            const tab1 = document.querySelector("div.wbpro-tab1");
            console.log("tab1", tab1);
            if (!tab1) return;

            const doneButtonsContainer = tab1.nextElementSibling;
            if (!doneButtonsContainer) return;

            const doneButtons = doneButtonsContainer.querySelectorAll(
              "div.wbpro-layer div.wbpro-layer-btn.woo-box-flex.woo-box-justifyCenter button",
            );
            console.log("doneButtons", doneButtons);

            const doneButton = Array.from(doneButtons).find((e) => "完成" === e.textContent);
            console.log("doneButton", doneButton);
            if (doneButton) {
              (doneButton as HTMLElement).click();
            }
          };
          const __mp = (
            globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
          ).__mpSpan;
          if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
          return __mpRun();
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

        async function selectContentDeclaration(): Promise<void> {
          const noDeclarationLabel = "我的内容无需声明";
          const popWrap = await waitForCondition(
            () =>
              Array.from(document.querySelectorAll(".woo-pop-wrap")).find((wrap) =>
                Boolean(
                  wrap.querySelector(
                    `div.wbpro-select[title*="内容声明"], div.wbpro-select[title="${noDeclarationLabel}"]`,
                  ),
                ),
              ) ?? null,
            10000,
          );
          if (!popWrap) return;

          const selectEl = popWrap.querySelector<HTMLElement>("div.wbpro-select");
          if (!selectEl || selectEl.getAttribute("title") === noDeclarationLabel) return;
          if (!popWrap.querySelector(".woo-pop-main")) {
            selectEl.click();
          }

          const optionButton = await waitForCondition(
            () =>
              Array.from(popWrap.querySelectorAll<HTMLButtonElement>(".woo-pop-main button")).find(
                (button) => button.textContent?.trim() === noDeclarationLabel,
              ) ?? null,
            5000,
          );
          if (!optionButton) return;
          optionButton.click();
          await sleep(300);

          const confirmButton = Array.from(popWrap.querySelectorAll<HTMLButtonElement>(".woo-pop-main button")).find(
            (button) => button.textContent?.trim() === "确定",
          );
          if (confirmButton) {
            confirmButton.click();
            await waitForCondition(() => !popWrap.querySelector(".woo-pop-main"), 5000);
          }
        }

        const selectedCover = await pickCoverForVideo(video, cover, horizontalCover, verticalCover);
        if (selectedCover) {
          await uploadCover(selectedCover);
        }

        try {
          await selectContentDeclaration();
        } catch (error) {
          console.warn("微博视频内容声明选择失败，继续发布流程:", error);
        }

        // 处理自动发布
        if (data.isAutoPublish) {
          const buttons = document.querySelectorAll("button");
          const sendButton = Array.from(buttons).find((button) =>
            button.textContent?.includes("发布"),
          ) as HTMLButtonElement;

          if (sendButton) {
            let attempts = 0;
            while (sendButton.disabled && attempts < 10) {
              await new Promise((resolve) => setTimeout(resolve, 3000));
              attempts++;
              console.log(`等待发布按钮启用中... 尝试 ${attempts}/10`);
            }

            if (sendButton.disabled) {
              throw new Error("发布按钮在10次尝试后仍然禁用");
            }

            console.log("点击发布按钮");
            sendButton.dispatchEvent(new Event("click", { bubbles: true }));
            await new Promise((resolve) => setTimeout(resolve, 3000));
            window.location.reload();
          } else {
            console.log('未找到"发布"按钮');
          }
        }
      } catch (error) {
        console.error("填入微博内容或上传视频时出错:", error);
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
