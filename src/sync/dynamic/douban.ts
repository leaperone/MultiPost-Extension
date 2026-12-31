import type { DynamicData, InjectorOutcome, SyncData } from "../common";

// 优先发布图文
export async function DynamicDouban(data: SyncData): Promise<InjectorOutcome> {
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
      const dynamicData = data.data as DynamicData;
      console.debug("DynamicDouban", data);

      // 辅助函数：等待元素出现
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

      // 激活全屏模式
      async function activateFullscreen() {
        try {
          await waitForElement("i.DRE-lite-editor-fullscreen");
          const fullscreenButton = document.querySelector("i.DRE-lite-editor-fullscreen") as HTMLElement;
          console.debug("fullscreenButton", fullscreenButton);

          if (fullscreenButton) {
            fullscreenButton.click();
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
        } catch (e) {
          console.debug("error", e);
          console.debug("全屏按钮未找到，继续执行");
        }
      }

      // 填写标题
      async function fillTitle() {
        if (!dynamicData.title) return;

        const titleTextarea = document.querySelector('textarea[placeholder="请输入标题"]') as HTMLTextAreaElement;
        console.debug("titleTextarea", titleTextarea);

        if (titleTextarea) {
          titleTextarea.value = dynamicData.title;
          titleTextarea.dispatchEvent(new Event("input", { bubbles: true }));
        }
      }

      // 填写内容
      async function fillContent() {
        // 查找内容编辑器
        const titleTextarea = document.querySelector('textarea[placeholder="请输入标题"]');
        let contentEditor = titleTextarea?.parentElement?.parentElement?.parentElement?.querySelector(
          'div[aria-placeholder="此刻你想要分享..."]',
        ) as HTMLElement;

        if (!contentEditor) {
          contentEditor = document.querySelector('div[aria-placeholder="此刻你想要分享..."]') as HTMLElement;
        }

        console.debug("contentEditor", contentEditor);

        if (contentEditor) {
          const tagSuffix = dynamicData.tags?.length ? ` ${dynamicData.tags.map((t) => `#${t}#`).join(" ")}` : "";
          const content = `${dynamicData.content || ""}${tagSuffix}`;

          // 使用粘贴事件填写内容
          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });

          pasteEvent.clipboardData!.setData("text/plain", content);
          pasteEvent.clipboardData!.setData("text/html", content);
          contentEditor.dispatchEvent(pasteEvent);
          contentEditor.dispatchEvent(new Event("click", { bubbles: true }));
          contentEditor.dispatchEvent(new Event("change", { bubbles: true }));

          // 等待内容更新
          await new Promise((resolve) => setTimeout(resolve, 500));

          console.debug("内容填写完成");
        } else {
          console.error("未找到内容编辑器");
        }
      }

      // 上传图片
      async function uploadFiles() {
        if (!dynamicData.images?.length) return;

        const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
        console.debug("fileInput", fileInput);

        if (!fileInput) {
          console.debug("未找到文件输入元素");
          return;
        }

        const dataTransfer = new DataTransfer();

        for (let i = 0; i < dynamicData.images.length; i++) {
          if (i >= 18) {
            console.debug("最多上传18张图片");
            break;
          }

          const fileInfo = dynamicData.images[i];
          if (!fileInfo.type.startsWith("image/")) {
            console.debug("skip non-image file", fileInfo);
            continue;
          }

          try {
            console.debug("try upload file", fileInfo);
            const response = await fetch(fileInfo.url);
            const arrayBuffer = await response.arrayBuffer();
            const file = new File([arrayBuffer], fileInfo.name, { type: fileInfo.type });
            dataTransfer.items.add(file);
          } catch (error) {
            console.error("上传文件失败:", error);
          }
        }

        if (dataTransfer.files.length > 0) {
          fileInput.files = dataTransfer.files;
          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));

          console.debug("文件上传操作完成");
          await new Promise((resolve) => setTimeout(resolve, 500));

          // 查找确认上传按钮
          const buttons = document.querySelectorAll('button[type="button"]');
          console.debug("buttons", buttons);

          const confirmButton = Array.from(buttons).find(
            (btn) => btn.textContent?.trim() === "确定上传",
          ) as HTMLButtonElement;

          console.debug("confirmButton", confirmButton);

          if (confirmButton) {
            confirmButton.click();
            await new Promise((resolve) => setTimeout(resolve, 3000));

            // 等待上传完成
            let attempts = 0;
            while (attempts <= 60) {
              attempts++;
              const uploadingElement = document.querySelector(".DRE-upload-status-text.uploading");
              console.debug("uploading", uploadingElement);

              if (uploadingElement) {
                await new Promise((resolve) => setTimeout(resolve, 1000));
              } else {
                break;
              }
            }
          }
        }
      }

      // 发布动态
      async function publishDynamic() {
        if (!data.isAutoPublish) return;

        const buttons = document.querySelectorAll('button[type="button"]');
        console.debug("buttons", buttons);

        const sendButton = Array.from(buttons).find((btn) => btn.textContent?.includes("发布")) as HTMLButtonElement;

        console.debug("sendButton", sendButton);

        if (sendButton) {
          console.debug("sendButton clicked");
          sendButton.click();
        } else {
          console.debug('未找到"发布"按钮');
        }
      }

      // 主流程
      try {
        await activateFullscreen();
        await fillTitle();
        await fillContent();
        await uploadFiles();
        await publishDynamic();
      } catch (error) {
        console.error("发布动态失败:", error);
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
