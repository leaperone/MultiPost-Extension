import type { InjectorOutcome, SyncData, VideoData } from "../common";

// 不支持发布视频
export async function VideoXiaoheihe(data: SyncData): Promise<InjectorOutcome> {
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

      try {
        const { content, video, title, description } = data.data as VideoData;

        await new Promise((resolve) => setTimeout(resolve, 3000));
        const titleEditorSelector = "div.hb-cpt__editor-title .ProseMirror.hb-editor";
        const contentEditorSelector = "div.video__edit-content .ProseMirror.hb-editor";

        // 等待编辑器元素出现
        await waitForElement(contentEditorSelector);
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 填写标题
        if (title) {
          try {
            await waitForElement(titleEditorSelector);
            const titleEditor = document.querySelector(titleEditorSelector);
            if (titleEditor) {
              (titleEditor as HTMLElement).focus();
              const titlePasteEvent = new ClipboardEvent("paste", {
                bubbles: true,
                cancelable: true,
                clipboardData: new DataTransfer(),
              });
              titlePasteEvent.clipboardData!.setData("text/plain", title);
              titleEditor.dispatchEvent(titlePasteEvent);
              await new Promise((resolve) => setTimeout(resolve, 500));
            }
          } catch {
            console.debug("未找到标题编辑器元素, 跳过标题填写");
          }
        }

        // 填写正文
        const contentEditor = document.querySelector(contentEditorSelector);
        if (!contentEditor) {
          console.debug("未找到正文编辑器元素");
          return __mpFinish(true);
        }

        (contentEditor as HTMLElement).focus();

        const contentPasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        contentPasteEvent.clipboardData!.setData("text/plain", description || content || "");
        contentEditor.dispatchEvent(contentPasteEvent);

        if (video) {
          const response = await fetch(video.url);
          const blob = await response.blob();
          const videoFile = new File([blob], video.name, { type: video.type });
          console.log(`文件: ${videoFile.name} ${videoFile.type} ${videoFile.size}`);

          await new Promise((resolve) => setTimeout(resolve, 1000));

          window.postMessage({ type: "XIAOHEIHE_VIDEO_UPLOAD", video: videoFile }, "*");
        }

        // 发布动态
        if (data.isAutoPublish) {
          const maxAttempts = 3;
          for (let attempt = 0; attempt < maxAttempts; attempt++) {
            const publishButton = document.querySelector<HTMLButtonElement>(
              "button.editor-publish__btn",
            ) as HTMLButtonElement;
            if (publishButton) {
              publishButton.click();
              console.log("已点击发布按钮");
              await new Promise((resolve) => setTimeout(resolve, 3000));
              window.location.reload();
              return __mpFinish(true);
            }
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
        }
      } catch (error) {
        console.error("小黑盒发布过程中出错:", error);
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
