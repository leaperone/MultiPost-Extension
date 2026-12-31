// Experimental publisher (待线上验证)
import type { DynamicData, InjectorOutcome, SyncData } from "~sync/common";

export async function DynamicPinterest(data: SyncData): Promise<InjectorOutcome> {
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
      function waitForElement(selector: string, timeout = 15000): Promise<Element> {
        return new Promise((resolve, reject) => {
          const exist = document.querySelector(selector);
          if (exist) {
            resolve(exist);
            return;
          }

          const observer = new MutationObserver(() => {
            const found = document.querySelector(selector);
            if (found) {
              observer.disconnect();
              resolve(found);
            }
          });

          observer.observe(document.body, { childList: true, subtree: true });
          setTimeout(() => {
            observer.disconnect();
            reject(new Error(`元素 "${selector}" 在 ${timeout}ms 内未出现`));
          }, timeout);
        });
      }

      function sleep(timeout: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, timeout));
      }

      try {
        const { title, content, images, videos } = data.data as DynamicData;
        const mediaFiles = [...(images || []), ...(videos || [])];

        await waitForElement("input#storyboard-upload-input");
        if (mediaFiles.length > 0) {
          const fileInputs = document.querySelectorAll('input#storyboard-upload-input[type="file"]');
          console.debug("fileInputs", fileInputs);
          if (!fileInputs.length) {
            console.debug("未找到文件输入元素");
            return __mpFinish(true);
          }

          const fileInput = fileInputs[fileInputs.length - 1] as HTMLInputElement;
          const fileDataTransfer = new DataTransfer();
          for (const media of mediaFiles) {
            console.debug("try upload file", media);
            const response = await fetch(media.url);
            const arrayBuffer = await response.arrayBuffer();
            const file = new File([arrayBuffer], media.name, { type: media.type });
            fileDataTransfer.items.add(file);
          }

          fileInput.files = fileDataTransfer.files;
          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));
          console.debug("文件上传操作完成");
        }

        await waitForElement("input#storyboard-selector-title:not(:disabled)");
        const titleInput = document.querySelector(
          "input#storyboard-selector-title:not(:disabled)",
        ) as HTMLInputElement | null;
        console.debug("titleInput", titleInput);
        if (titleInput) {
          titleInput.value = title || "";
          titleInput.dispatchEvent(new Event("input", { bubbles: true }));
        }

        const editor = document.querySelector('div[contenteditable="true"]') as HTMLElement | null;
        console.debug("qlEditor", editor);
        if (!editor) {
          console.debug("未找到编辑器元素");
          return __mpFinish(true);
        }

        editor.focus();
        const pasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        pasteEvent.clipboardData?.setData("text/plain", content || "");
        editor.dispatchEvent(pasteEvent);
        await sleep(1000);

        const sendButton = document.querySelector(
          'div[data-test-id="storyboard-creation-nav-done"] button',
        ) as HTMLElement | null;
        console.debug("sendButton", sendButton);
        if (sendButton) {
          if (data.isAutoPublish === true) {
            console.debug("sendButton clicked");
            sendButton.dispatchEvent(new Event("click", { bubbles: true }));
          }
        } else {
          console.debug("未找到'发送'按钮");
        }
      } catch (error) {
        console.error("Pinterest 动态发布失败:", error);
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
