import type { DynamicData, InjectorOutcome, SyncData } from "../common";

export async function DynamicXiaoheihe(data: SyncData): Promise<InjectorOutcome> {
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
      const { title, content, images, tags } = data.data as DynamicData;
      // 辅助函数：等待元素出现
      function waitForElement(selector: string, timeout = 15000): Promise<Element> {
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

      async function waitForAnyElement(selectors: string[], timeout = 15000): Promise<Element> {
        const findInOrder = (): Element | null => {
          for (const selector of selectors) {
            const matched = document.querySelector(selector);
            if (matched) return matched;
          }
          return null;
        };
        const immediate = findInOrder();
        if (immediate) return immediate;
        const found = await waitForElement(selectors.join(", "), timeout);
        return findInOrder() ?? found;
      }

      try {
        const titleEditorSelectors = [
          'div.editor-title__container > div[contenteditable="true"]',
          "div.hb-cpt__editor-title .ProseMirror.hb-editor",
        ];
        const contentEditorSelectors = [
          'div.image-text__edit-content--inner > div[contenteditable="true"]',
          "div.image-text__edit-content .ProseMirror.hb-editor",
        ];

        // 等待编辑器元素出现
        const contentEditor = await waitForAnyElement(contentEditorSelectors);
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 填写标题
        if (title) {
          try {
            const titleEditor = await waitForAnyElement(titleEditorSelectors);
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
        const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}`).join(" ")}` : "";
        contentPasteEvent.clipboardData!.setData("text/plain", `${content || ""}${tagSuffix}`);
        contentEditor.dispatchEvent(contentPasteEvent);

        // 处理媒体上传（图片和视频）
        if (images.length > 0) {
          const imageData = [];
          for (const file of images) {
            const response = await fetch(file.url);
            const blob = await response.blob();
            const imageFile = new File([blob], file.name, { type: file.type });
            console.log(`文件: ${imageFile.name} ${imageFile.type} ${imageFile.size}`);
            imageData.push(imageFile);
          }
          await new Promise((resolve) => setTimeout(resolve, 1000));

          window.postMessage({ type: "XIAOHEIHE_IMAGE_UPLOAD", images: imageData }, "*");
          await new Promise((resolve) => setTimeout(resolve, 2000));
          for (let attempt = 0; attempt < 30; attempt++) {
            const uploadingProgress = document.querySelector(
              ".hb-cpt__progress.editor-image-wrapper__box-uploading-progess",
            );
            if (!uploadingProgress) break;
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
        }

        // 判断是否自动发布
        if (!data.isAutoPublish) return __mpFinish(true);

        // 等待一段时间确保文件上传完成
        await new Promise((resolve) => setTimeout(resolve, 3000));

        // 查找发布按钮（优先参考脚本主按钮选择器，回退到通用按钮）
        const publishButton =
          document.querySelector<HTMLButtonElement>("button.editor-publish__btn.main-btn") ??
          document.querySelector<HTMLButtonElement>("button.editor-publish__btn");

        console.debug("sendButton", publishButton);

        if (publishButton) {
          // 如果找到发布按钮，检查是否可点击
          let attempts = 0;
          while (publishButton.disabled && attempts < 10) {
            await new Promise((resolve) => setTimeout(resolve, 3000));
            attempts++;
            console.debug(`Waiting for send button to be enabled. Attempt ${attempts}/10`);
          }

          if (publishButton.disabled) {
            console.debug("Send button is still disabled after 10 attempts");
            return __mpFinish(true);
          }

          console.debug("sendButton clicked");
          // 点击发布按钮
          const clickEvent = new Event("click", { bubbles: true });
          publishButton.dispatchEvent(clickEvent);
        } else {
          throw new Error("未找到发布按钮");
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
