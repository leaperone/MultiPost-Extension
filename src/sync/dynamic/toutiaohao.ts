import type { DynamicData, InjectorOutcome, SyncData } from "../common";

// 不支持发布视频
export async function DynamicToutiaohao(data: SyncData): Promise<InjectorOutcome> {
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
        const { content, images, tags } = data.data as DynamicData;

        // 等待编辑器出现并输入内容
        await waitForElement('div[contenteditable="true"]');
        await new Promise((resolve) => setTimeout(resolve, 1000));

        const editor = document.querySelector('div[contenteditable="true"]') as HTMLDivElement;
        console.debug("qlEditor", editor);
        if (!editor) {
          console.debug("未找到编辑器元素");
          return __mpFinish(true);
        }

        const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}#`).join(" ")}` : "";
        editor.innerText = `${content || ""}${tagSuffix}`;
        editor.focus();
        editor.dispatchEvent(new Event("input", { bubbles: true }));
        await new Promise((resolve) => setTimeout(resolve, 3000));

        // 移除已存在的图片
        const removeExistingImages = async () => {
          for (let i = 0; i < 20; i++) {
            const closeButton = document.querySelector(".image-remove-btn");
            if (!closeButton) break;
            console.debug("Clicking close button", closeButton);
            (closeButton as HTMLElement).click();
            await new Promise((resolve) => setTimeout(resolve, 500));
          }
        };

        await removeExistingImages();

        // 处理图片上传
        if (images?.length > 0) {
          const uploadButtons = Array.from(document.querySelectorAll("button.syl-toolbar-button"));
          const uploadButton =
            uploadButtons.find((button) => button.textContent?.includes(" 图片")) ??
            uploadButtons.find((button) => button.textContent?.trim().includes("图片"));

          if (uploadButton) {
            console.debug("Found upload image button", uploadButton);
            uploadButton.dispatchEvent(new Event("click", { bubbles: true }));
            await new Promise((resolve) => setTimeout(resolve, 3000));

            const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
            console.debug("fileInput", fileInput);

            if (!fileInput) {
              console.debug("未找到文件输入元素");
              return __mpFinish(true);
            }

            const dataTransfer = new DataTransfer();
            for (const image of images || []) {
              if (!image.type.startsWith("image/")) {
                console.debug("skip non-image file", image);
                continue;
              }
              console.debug("try upload file", image);
              const response = await fetch(image.url);
              const arrayBuffer = await response.arrayBuffer();
              const file = new File([arrayBuffer], image.name, { type: image.type });
              dataTransfer.items.add(file);
              console.debug("uploaded");
            }

            if (dataTransfer.files.length > 0) {
              fileInput.files = dataTransfer.files;
              fileInput.dispatchEvent(new Event("change", { bubbles: true }));
              fileInput.dispatchEvent(new Event("input", { bubbles: true }));
              console.debug("文件上传操作完成");
            }

            await new Promise((resolve) => setTimeout(resolve, 5000));

            const confirmButton = document.querySelector(
              'button[data-e2e="imageUploadConfirm-btn"]',
            ) as HTMLButtonElement;
            console.debug("confirmButton", confirmButton);
            if (confirmButton) {
              console.debug("Clicking confirm button for image upload");
              confirmButton.dispatchEvent(new Event("click", { bubbles: true }));
              await new Promise((resolve) => setTimeout(resolve, 2000));
            } else {
              console.debug("未找到图片上传确认按钮");
            }
          }
        }

        const publishButton = document.querySelector("button.publish-content") as HTMLButtonElement;
        console.debug("sendButton", publishButton);

        if (publishButton) {
          if (data.isAutoPublish) {
            console.debug("sendButton clicked");
            publishButton.dispatchEvent(new Event("click", { bubbles: true }));
          }
        } else {
          console.debug("未找到'发送'按钮");
        }
      } catch (error) {
        console.error("头条号发布过程中出错:", error);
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
