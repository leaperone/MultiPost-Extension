import type { DynamicData, InjectorOutcome, SyncData } from "../common";

export async function DynamicZSXQ(data: SyncData): Promise<InjectorOutcome> {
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

      const { title, content, images, tags } = data.data as DynamicData;

      const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}#`).join(" ")}` : "";
      const postContent = `${title ? `${title}\n` : ""}${content || ""}${tagSuffix}`;

      try {
        // 等待帖子头部元素
        const postTopicHead = (await waitForElement(".post-topic-head")) as HTMLElement;
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 点击发帖按钮
        console.debug("postTopicHead", postTopicHead);
        if (!postTopicHead) {
          console.debug("未找到帖子头部元素");
          return __mpFinish(true);
        }

        postTopicHead.click();
        const clickEvent = new Event("click", { bubbles: true });
        postTopicHead.dispatchEvent(clickEvent);
        await new Promise((resolve) => setTimeout(resolve, 3000));

        // 找到编辑器并填写内容
        const editor = document.querySelector(".ql-editor") as HTMLElement;
        console.debug("editor", editor);
        if (!editor) {
          console.debug("未找到编辑器元素");
          return __mpFinish(true);
        }

        editor.innerHTML = "";
        await new Promise((resolve) => setTimeout(resolve, 500));
        editor.focus();

        // 粘贴内容
        const pasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        pasteEvent.clipboardData.setData("text/plain", postContent || "");
        editor.dispatchEvent(pasteEvent);
        await new Promise((resolve) => setTimeout(resolve, 100));
        editor.blur();
        await new Promise((resolve) => setTimeout(resolve, 500));

        console.debug("editor-->", editor, editor.textContent);

        // 处理图片上传
        if (images && images.length > 0) {
          const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
          console.debug("fileInput", fileInput);
          if (!fileInput) {
            console.debug("未找到文件输入元素");
            return __mpFinish(true);
          }

          const dataTransfer = new DataTransfer();
          for (const image of images) {
            if (!image.type.startsWith("image/")) continue;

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
            const changeEvent = new Event("change", { bubbles: true });
            fileInput.dispatchEvent(changeEvent);
            const inputEvent = new Event("input", { bubbles: true });
            fileInput.dispatchEvent(inputEvent);
            console.debug("文件上传操作完成");
          }

          await new Promise((resolve) => setTimeout(resolve, 5000));
        }

        // 发布内容
        const submitButtons = document.querySelectorAll(".submit-btn");
        const publishButton = Array.from(submitButtons).find((el) => el.textContent?.includes("发布"));
        console.debug("publishButton", publishButton);

        if (publishButton && data.isAutoPublish) {
          console.debug("publishButton clicked");
          const clickEvent = new Event("click", { bubbles: true });
          publishButton.dispatchEvent(clickEvent);
        } else {
          console.debug('未找到"发布"按钮');
        }
      } catch (error) {
        console.error("发布内容时出错:", error);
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
