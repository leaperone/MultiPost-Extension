import type { DynamicData, InjectorOutcome, SyncData } from "../common";

// 不支持发布视频
export async function DynamicBaijiahao(data: SyncData): Promise<InjectorOutcome> {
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
      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

      async function waitForElementOptional(selector: string, timeout = 10000): Promise<Element | null> {
        return waitForElement(selector, timeout).catch(() => null);
      }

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

      async function openImageModal(): Promise<boolean> {
        for (let attempt = 1; attempt <= 3; attempt++) {
          const uploadButton =
            document.querySelector<HTMLElement>('div[class*="-empty"]') ??
            document.querySelector<HTMLElement>("div.uploader-plus");
          if (!uploadButton) break;
          console.debug("Found upload image button", uploadButton);
          uploadButton.click();
          const modalBody = await waitForElementOptional(".cheetah-modal-body", 4000);
          if (modalBody && modalBody.getBoundingClientRect().width > 0) {
            const localImageTab = Array.from(document.querySelectorAll("div.cheetah-tabs-tab-btn")).find((tab) =>
              tab.textContent?.includes("本地图片"),
            );
            console.debug("uploadImageTab", localImageTab);
            if (localImageTab) {
              localImageTab.dispatchEvent(new Event("click", { bubbles: true }));
              await sleep(500);
            }
            return true;
          }
          await sleep(1000);
        }
        return false;
      }

      try {
        const { content, images, title, tags } = data.data as DynamicData;

        // 等待编辑器出现并输入内容
        await waitForElement('div[contenteditable="true"], textarea#content');
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 更新编辑器内容（优先参考脚本的 contenteditable，其次回退到 textarea#content）
        const editor =
          document.querySelector<HTMLElement>('div[contenteditable="true"]') ??
          document.querySelector<HTMLElement>("textarea#content");
        if (editor) {
          const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}`).join(" ")}` : "";
          const combinedContent = `${title ? `${title}\n\n` : ""}${content || ""}${tagSuffix}`;
          if (editor instanceof HTMLTextAreaElement) {
            editor.value = combinedContent;
            editor.dispatchEvent(new Event("input", { bubbles: true }));
            editor.dispatchEvent(new Event("change", { bubbles: true }));
          } else {
            const pasteEvent = new ClipboardEvent("paste", {
              bubbles: true,
              cancelable: true,
              clipboardData: new DataTransfer(),
            });
            pasteEvent.clipboardData?.setData("text/plain", combinedContent);
            editor.dispatchEvent(pasteEvent);
          }
          console.debug("contentEditor", editor, combinedContent);
        }

        // 清除已有图片（参考脚本在上传前最多清理 20 张）
        for (let i = 0; i < 20; i++) {
          const removeButton = document.querySelector<HTMLElement>("span.op-remove");
          if (!removeButton) break;
          removeButton.click();
          await sleep(500);
        }

        // 处理图片上传
        if (images.length > 0) {
          const modalOpened = await openImageModal();
          if (modalOpened) {
            const fileInput = ((await waitForElementOptional(
              '.cheetah-modal-body input[type="file"][accept="image/*"]',
              8000,
            )) || document.querySelector('input[type="file"][accept="image/*"]')) as HTMLInputElement | null;
            console.debug("fileInput", fileInput);

            if (!fileInput) {
              console.debug("未找到文件输入元素");
              return __mpFinish(true);
            }

            const dataTransfer = new DataTransfer();

            for (const image of images) {
              if (!image.type.startsWith("image/")) {
                console.debug("Skipping non-image file:", image);
                continue;
              }

              console.debug("try upload file", image);
              const response = await fetch(image.url);
              const arrayBuffer = await response.arrayBuffer();
              const file = new File([arrayBuffer], image.name, { type: image.type });
              dataTransfer.items.add(file);
              console.debug("uploaded");
              if (dataTransfer.files.length >= 9) break;
            }

            if (dataTransfer.files.length > 0) {
              fileInput.files = dataTransfer.files;
              fileInput.dispatchEvent(new Event("change", { bubbles: true }));
              fileInput.dispatchEvent(new Event("input", { bubbles: true }));
              console.debug("文件上传操作完成");
            }

            // 等待弹窗内显示上传成功提示
            await waitForCondition(
              () => /张上传成功/.test(document.querySelector(".cheetah-modal-body")?.textContent || ""),
              20000,
            );

            // 重试点击确认按钮直到弹窗关闭
            for (let attempt = 1; attempt <= 10; attempt++) {
              const confirmButton = Array.from(
                document.querySelectorAll<HTMLButtonElement>("button.cheetah-public"),
              ).find((button) => button.textContent?.includes("确认"));
              if (!confirmButton) break;
              console.debug("Clicking confirm button for image upload", attempt);
              confirmButton.click();
              const closed = await waitForCondition(() => {
                const modalBody = document.querySelector(".cheetah-modal-body");
                return !modalBody || modalBody.getBoundingClientRect().width === 0;
              }, 2000);
              if (closed) break;
            }
            await sleep(2000);
          }
        }

        // 发布内容
        await new Promise((resolve) => setTimeout(resolve, 5000));
        const publishButton = document.querySelector("button.events-op-bar-pub-btn-blue") as HTMLButtonElement;

        if (publishButton) {
          if (data.isAutoPublish) {
            console.debug("点击发布按钮");
            publishButton.click();
          }
        } else {
          console.debug("未找到发布按钮");
        }
      } catch (error) {
        console.error("百家号发布过程中出错:", error);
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
