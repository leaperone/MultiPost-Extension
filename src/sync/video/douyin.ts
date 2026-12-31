import type { FileData, InjectorOutcome, SyncData, VideoData } from "../common";

export async function VideoDouyin(data: SyncData): Promise<InjectorOutcome> {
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
      let failureReported = false;
      const report = (step: string, outcome: string, reasonCode?: string): void => {
        if (outcome === "failed") failureReported = true;
        try {
          const mark = (globalThis as { __mpMark?: (step: string, outcome: string, reasonCode?: string) => void })
            .__mpMark;
          if (typeof mark === "function") mark(step, outcome, reasonCode);
        } catch {
          /* Telemetry must not break publishing. */
        }
      };
      // injectFunction is serialized by chrome.scripting.executeScript; helpers must live inside this function.
      /**
       * Format date to yyyy-MM-dd HH:mm format
       * @param date - Date object to format
       * @returns Formatted date string
       */
      function formatDate(date: Date): string {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");
        const hours = String(date.getHours()).padStart(2, "0");
        const minutes = String(date.getMinutes()).padStart(2, "0");
        return `${year}-${month}-${day} ${hours}:${minutes}`;
      }

      function waitForElement(selector: string | string[], timeout = 10000): Promise<Element> {
        const selectors = Array.isArray(selector) ? selector : [selector];
        const selectorLabel = selectors.join(", ");
        const findFirst = () => {
          for (const sel of selectors) {
            const found = document.querySelector(sel);
            if (found) return found;
          }
          return null;
        };
        return new Promise((resolve, reject) => {
          let settled = false;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const element = findFirst();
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
            const element = findFirst();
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
            const step = selectorLabel.includes("file")
              ? "media_upload"
              : /input|textarea|editor|contenteditable/i.test(selectorLabel)
                ? "text_fill"
                : "page_open";
            report(step, "failed", "element_not_found");
            reject(new Error(`Element with selector "${selectorLabel}" not found within ${timeout}ms`));
          }, timeout);
        });
      }

      async function uploadVideo(file: File): Promise<void> {
        const __mpRun = async () => {
          const fileInput = (await waitForElement("input[type=file]")) as HTMLInputElement;

          // 创建一个新的 File 对象，因为某些浏览器可能不允许直接设置 fileInput.files
          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(file);
          fileInput.files = dataTransfer.files;

          // 触发 change 事件
          const changeEvent = new Event("change", { bubbles: true });
          fileInput.dispatchEvent(changeEvent);

          // 触发 input 事件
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

      function visibleButtonByText(text: string): HTMLButtonElement | undefined {
        return Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find(
          (button) => button.offsetParent !== null && button.textContent?.trim() === text,
        );
      }

      // Editor buttons stay disabled while Douyin processes an uploaded cover; wait (max 60s) before clicking.
      async function clickWhenEnabled(text: string, timeout = 60000): Promise<boolean> {
        const deadline = Date.now() + timeout;
        while (Date.now() < deadline) {
          const button = visibleButtonByText(text);
          if (button && !button.disabled && !button.className.includes("disabled")) {
            button.click();
            await new Promise((resolve) => setTimeout(resolve, 1500));
            return true;
          }
          await new Promise((resolve) => setTimeout(resolve, 500));
        }
        console.error(`抖音封面编辑器按钮“${text}”在 ${timeout}ms 内不可点击`);
        return false;
      }

      // The cover editor hosts several image inputs (AI reference, replace, upload); target the "上传封面" one.
      function findCoverFileInput(): HTMLInputElement | null {
        const inputs = Array.from(
          document.querySelectorAll<HTMLInputElement>('input[type="file"].semi-upload-hidden-input'),
        );
        const labelled = inputs.filter((input) => {
          let node: HTMLElement | null = input.parentElement;
          for (let depth = 0; node && depth < 4; depth++, node = node.parentElement) {
            if (node.innerText?.includes("上传封面")) return true;
          }
          return false;
        });
        return labelled[labelled.length - 1] ?? inputs[inputs.length - 1] ?? null;
      }

      async function putCoverFile(cover: FileData): Promise<boolean> {
        if (!cover.type?.includes("image/")) {
          console.error("提供的封面文件不是图片类型", cover);
          return false;
        }
        const fileInput = findCoverFileInput();
        if (!fileInput) {
          console.error("未找到封面上传输入框");
          return false;
        }
        const response = await fetch(cover.url);
        const imageFile = new File([await response.arrayBuffer()], cover.name, { type: cover.type });
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(imageFile);
        fileInput.files = dataTransfer.files;
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
        fileInput.dispatchEvent(new Event("input", { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 3000));
        return true;
      }

      // Douyin now has vertical (3:4) and horizontal (4:3) cover slots edited in one modal.
      // After "完成" it may ask "设置横封面获更多流量" (暂不设置 / 设置横封面); answer it instead of stalling.
      async function uploadCovers(vertical: FileData | undefined, horizontal: FileData | undefined): Promise<boolean> {
        const __mpRun = async () => {
          const coverUploadContainer = await waitForElement("div.content-upload-new");
          const coverUploadButton = coverUploadContainer?.firstChild?.firstChild?.firstChild as HTMLElement | null;
          if (!coverUploadButton) {
            console.error("未找到封面入口");
            return false;
          }
          coverUploadButton.click();
          await new Promise((resolve) => setTimeout(resolve, 1500));

          let ok = true;
          if (vertical) ok = (await putCoverFile(vertical)) && ok;
          ok = (await clickWhenEnabled("完成")) && ok;

          const skip = visibleButtonByText("暂不设置");
          if (skip) {
            if (horizontal) {
              console.info("[MultiPost:step]", "上传横封面…");
              // Use the prompt's own "设置横封面" (sibling of "暂不设置"), not the editor footer button of the same name.
              const promptSetHorizontal = Array.from(
                skip.parentElement?.querySelectorAll<HTMLButtonElement>("button") ?? [],
              ).find((button) => button.textContent?.trim() === "设置横封面");
              if (promptSetHorizontal) {
                promptSetHorizontal.click();
                await new Promise((resolve) => setTimeout(resolve, 1500));
              } else {
                ok = (await clickWhenEnabled("设置横封面", 10000)) && ok;
              }
              ok = (await putCoverFile(horizontal)) && ok;
              ok = (await clickWhenEnabled("完成")) && ok;
              if (visibleButtonByText("暂不设置")) await clickWhenEnabled("暂不设置", 10000);
            } else {
              await clickWhenEnabled("暂不设置", 10000);
            }
          }

          const stillOpen = Boolean(visibleButtonByText("完成") && visibleButtonByText("上传封面"));
          if (stillOpen) console.error("抖音封面编辑器未能关闭");
          if (ok && !stillOpen) report("cover_upload", "succeeded");
          else report("cover_upload", "failed", stillOpen ? "upload_timeout" : "execution_failed");
          return ok && !stillOpen;
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
        return __mpRun();
      }

      try {
        const { content, video, title, tags, cover, horizontalCover, verticalCover, scheduledPublishTime } =
          data.data as VideoData;
        // 处理视频上传
        if (video) {
          console.info("[MultiPost:step]", "上传视频…");
          const response = await fetch(video.url);
          const blob = await response.blob();
          const videoFile = new File([blob], video.name, { type: video.type });
          console.log(`视频文件: ${videoFile.name} ${videoFile.type} ${videoFile.size}`);

          await uploadVideo(videoFile);
          console.log("视频上传已初始化");
        }

        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 处理标题输入（优先参考脚本精确 placeholder，回退子串匹配）
        console.info("[MultiPost:step]", "填写标题和正文…");
        const titleInput = (await waitForElement([
          'input[placeholder="填写作品标题，为作品获得更多流量"]',
          'input[placeholder*="作品标题"]',
        ])) as HTMLInputElement;
        if (titleInput) {
          // The title is a React-controlled semi-input; write through the native setter so the value sticks.
          const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
          if (setValue) setValue.call(titleInput, title || "");
          else titleInput.value = title || "";
          titleInput.dispatchEvent(new Event("input", { bubbles: true }));
          titleInput.dispatchEvent(new Event("change", { bubbles: true }));
          console.log("标题已填写:", titleInput.value);
          await new Promise((resolve) => setTimeout(resolve, 300));
          if (titleInput.value === (title || "")) report("text_fill", "succeeded");
          else report("text_fill", "failed", "verify_mismatch");
        }

        // 填写内容和标签
        const contentEditor = (await waitForElement(
          'div.zone-container.editor-kit-container.editor.editor-comp-publish[contenteditable="true"]',
        )) as HTMLDivElement;
        if (contentEditor) {
          // 填写描述内容
          contentEditor.focus();
          const contentPasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });

          contentPasteEvent.clipboardData.setData("text/plain", `${content} `);
          contentEditor.dispatchEvent(contentPasteEvent);

          // 处理标签
          if (tags && tags.length > 0) {
            console.info("[MultiPost:step]", "添加标签…");
            const tagsToSync = tags.slice(0, 5);
            for (const tag of tagsToSync) {
              console.log("添加标签:", tag);
              contentEditor.focus();

              const pasteEvent = new ClipboardEvent("paste", {
                bubbles: true,
                cancelable: true,
                clipboardData: new DataTransfer(),
              });

              pasteEvent.clipboardData.setData("text/plain", ` #${tag}`);
              contentEditor.dispatchEvent(pasteEvent);
              // Accept the topic suggestion so the tag becomes a real topic instead of plain text.
              await new Promise((resolve) => setTimeout(resolve, 800));
              contentEditor.dispatchEvent(
                new KeyboardEvent("keydown", {
                  bubbles: true,
                  cancelable: true,
                  key: "Enter",
                  code: "Enter",
                  keyCode: 13,
                  which: 13,
                }),
              );

              await new Promise((resolve) => setTimeout(resolve, 1000));
            }
          }
        }

        // 竖封面位用 verticalCover（缺省回退 cover），横封面位用 horizontalCover。
        const verticalTarget = verticalCover ?? cover;
        if (verticalTarget || horizontalCover) {
          console.info("[MultiPost:step]", "上传封面…");
          await new Promise((resolve) => setTimeout(resolve, 2000));
          await uploadCovers(verticalTarget, horizontalCover);
        }

        // 处理定时发布
        if (scheduledPublishTime) {
          console.info("[MultiPost:step]", "设置定时发布…");
          await new Promise((resolve) => setTimeout(resolve, 2000));
          const labels = document.querySelectorAll("label");
          console.log("labels -->", labels);
          const scheduledLabel = Array.from(labels).find((label) => label.textContent?.includes("定时发布"));
          console.log("scheduledLabel -->", scheduledLabel);
          if (scheduledLabel) {
            (scheduledLabel as HTMLElement).click();
            await new Promise((resolve) => setTimeout(resolve, 500));

            const publishTimeInput = document.querySelector('input[format="yyyy-MM-dd HH:mm"]') as HTMLInputElement;
            console.log("publishTimeInput -->", publishTimeInput);
            if (publishTimeInput) {
              publishTimeInput.value = formatDate(new Date(scheduledPublishTime));
              publishTimeInput.dispatchEvent(new Event("input", { bubbles: true }));
              publishTimeInput.dispatchEvent(new Event("change", { bubbles: true }));
              console.log("定时发布时间已设置:", publishTimeInput.value);
            }
          }
        }

        console.info("[MultiPost:step]", "检查填充结果…");

        if (data.isAutoPublish === true) {
          console.info("[MultiPost:step]", "点击发布…");
          await new Promise((resolve) => setTimeout(resolve, 3000));
          const buttons = document.querySelectorAll("button");
          const publishButton = Array.from(buttons).find((button) => button.textContent === "发布");

          if (publishButton) {
            console.log("点击发布按钮");
            publishButton.click();
          } else {
            console.log('未找到"发布"按钮');
            report("submit", "failed", "submit_not_found");
          }
        }
      } catch (error) {
        console.error("DouyinVideo 发布过程中出错:", error);
        if (!failureReported) report("text_fill", "failed", "execution_failed");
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
