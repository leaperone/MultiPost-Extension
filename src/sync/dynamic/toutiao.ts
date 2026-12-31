import type { DynamicData, InjectorOutcome, SyncData } from "../common";

// 不支持发布视频
export async function DynamicToutiao(data: SyncData): Promise<InjectorOutcome> {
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
        const { content, images, title, tags } = data.data as DynamicData;

        // 等待编辑器出现
        const editor = (await waitForElement('div[contenteditable="true"]')) as HTMLElement;
        await new Promise((resolve) => setTimeout(resolve, 1000));

        if (editor) {
          // 更新编辑器内容，将标题和内容合并
          const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}#`).join(" ")}` : "";
          const combinedContent = `${title ? `${title}\n\n` : ""}${content || ""}${tagSuffix}`;
          editor.innerText = combinedContent;
          editor.focus();
          editor.dispatchEvent(new Event("input", { bubbles: true }));
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }

        // 清除已有图片
        const clearExistingImages = async () => {
          for (let i = 0; i < 20; i++) {
            const closeButton = document.querySelector(".image-remove-btn") as HTMLElement;
            if (!closeButton) break;
            closeButton.click();
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
        };
        await clearExistingImages();

        // 处理图片上传
        if (images?.length > 0) {
          const uploadButtons = Array.from(document.querySelectorAll("button.syl-toolbar-button"));
          const uploadButton =
            uploadButtons.find((button) => button.textContent?.includes(" 图片")) ??
            uploadButtons.find((button) => button.textContent?.trim().includes("图片"));

          if (uploadButton) {
            uploadButton.dispatchEvent(new Event("click", { bubbles: true }));
            await new Promise((resolve) => setTimeout(resolve, 1000));

            const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
            if (fileInput) {
              const dataTransfer = new DataTransfer();

              for (const image of images) {
                if (!image.type.startsWith("image/")) {
                  console.log("跳过非图片文件:", image);
                  continue;
                }

                const response = await fetch(image.url);
                const arrayBuffer = await response.arrayBuffer();
                const file = new File([arrayBuffer], image.name, { type: image.type });
                dataTransfer.items.add(file);
              }

              if (dataTransfer.files.length > 0) {
                fileInput.files = dataTransfer.files;
                fileInput.dispatchEvent(new Event("change", { bubbles: true }));
                fileInput.dispatchEvent(new Event("input", { bubbles: true }));
              }

              // 等待上传完成
              await new Promise((resolve) => setTimeout(resolve, 5000));

              // 点击确认按钮
              const confirmButton = document.querySelector('button[data-e2e="imageUploadConfirm-btn"]');
              if (confirmButton) {
                confirmButton.dispatchEvent(new Event("click", { bubbles: true }));
                await new Promise((resolve) => setTimeout(resolve, 2000));
              }
            }
          }
        }

        // 发布内容
        const publishButton = document.querySelector("button.publish-content") as HTMLButtonElement;
        if (publishButton) {
          if (data.isAutoPublish) {
            publishButton.dispatchEvent(new Event("click", { bubbles: true }));
          }
        }
      } catch (error) {
        console.error("头条发布过程中出错:", error);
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
