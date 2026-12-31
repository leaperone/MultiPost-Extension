import type { InjectorOutcome, SyncData, VideoData } from "../common";

export async function VideoEastmoney(data: SyncData): Promise<InjectorOutcome> {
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

      async function findElementByText(
        selector: string,
        text: string,
        maxRetries = 5,
        retryInterval = 1000,
      ): Promise<Element | null> {
        for (let i = 0; i < maxRetries; i++) {
          const elements = document.querySelectorAll(selector);
          const element = Array.from(elements).find((element) => element.textContent?.includes(text));

          if (element) {
            return element;
          }

          console.log(`未找到包含文本 "${text}" 的元素，尝试次数：${i + 1}`);
          await new Promise((resolve) => setTimeout(resolve, retryInterval));
        }

        console.error(`在 ${maxRetries} 次尝试后未找到包含文本 "${text}" 的元素`);
        return null;
      }

      async function uploadVideo(file: File): Promise<void> {
        const __mpRun = async () => {
          const fileInput = (await waitForElement('input[id="uploadVideo"]')) as HTMLInputElement;

          // 创建一个新的 File 对象，因为某些浏览器可能不允许直接设置 fileInput.files
          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(file);
          fileInput.files = dataTransfer.files;

          // 触发 change 事件
          const changeEvent = new Event("change", { bubbles: true });
          fileInput.dispatchEvent(changeEvent);

          console.log("视频上传事件已触发");
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("media_upload", __mpRun, "unknown");
        return __mpRun();
      }

      try {
        const { content, video, title, description } = data.data as VideoData;
        // 处理视频上传
        if (video) {
          const response = await fetch(video.url);
          const blob = await response.blob();
          const videoFile = new File([blob], video.name, { type: video.type });
          console.log(`视频文件: ${videoFile.name} ${videoFile.type} ${videoFile.size}`);

          await uploadVideo(videoFile);
          console.log("视频上传已初始化");
        } else {
          console.error("没有视频文件");
          return __mpFinish(true);
        }

        await new Promise((resolve) => setTimeout(resolve, 5000));

        const body = description || content;
        const contentToInsert = title ? `${title}\n${body}` : body;

        // 等待简介编辑器出现并输入内容
        const editor = (await waitForElement('textarea[id="videoArtTitle"]')) as HTMLDivElement;
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 直接设置文本内容
        editor.textContent = contentToInsert;

        // 触发 input 事件
        const pasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        pasteEvent.clipboardData.setData("text/plain", contentToInsert);
        editor.dispatchEvent(pasteEvent);

        // 处理标签
        await new Promise((resolve) => setTimeout(resolve, 5000));

        // 如果需要自动发布
        if (data.isAutoPublish) {
          const submitButtonSpan = await findElementByText("span", "发布");
          if (submitButtonSpan) {
            console.log("点击发布按钮");
            submitButtonSpan.parentElement?.click();
          } else {
            console.log('未找到"发布"按钮');
          }
        }
      } catch (error) {
        console.error("EastmoneyVideo 发布过程中出错:", error);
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
