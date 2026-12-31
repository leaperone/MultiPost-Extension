import type { DynamicData, InjectorOutcome, SyncData } from "../common";

// 优先发布图文
export async function DynamicDedao(data: SyncData): Promise<InjectorOutcome> {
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
      console.debug("DynamicDedao", data);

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

      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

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

      async function dispatchUploadWithRetry(dataTransfer: DataTransfer): Promise<boolean> {
        for (let attempt = 1; attempt <= 5; attempt++) {
          const inputs = Array.from(
            document.querySelectorAll<HTMLInputElement>(".pc-multi-file-upload__input, input[type='file']"),
          );
          if (inputs.length === 0) {
            await sleep(500);
            continue;
          }
          for (const input of inputs) {
            input.files = dataTransfer.files;
            input.dispatchEvent(new Event("change", { bubbles: true }));
            input.dispatchEvent(new Event("input", { bubbles: true }));
          }
          const previewReady = await waitForCondition(
            () =>
              Boolean(
                document.querySelector(
                  ".upload-wrap img, .pc-multi-file-upload--container img, .pc-upload__picture-card img",
                ),
              ),
            5000,
          );
          if (previewReady) return true;
          await sleep(1000);
        }
        return false;
      }

      // 填写内容
      async function fillContent() {
        await waitForElement("div#richEditor");
        await sleep(1000);

        const editor = document.querySelector("div#richEditor") as HTMLDivElement;
        if (editor) {
          // 使用选区清空编辑器内容，避免破坏富文本内部状态
          editor.focus();
          document.execCommand("selectAll", false);
          document.execCommand("delete", false);
          await sleep(300);

          // 拼接标题、正文、tags(得到没有 hashtag 语义,直接以普通文本附在末尾)
          const tagSuffix = dynamicData.tags?.length ? ` ${dynamicData.tags.map((t) => `#${t}`).join(" ")}` : "";
          const fullContent = `${dynamicData.title ? `${dynamicData.title}\n\n` : ""}${dynamicData.content || ""}${tagSuffix}`;

          // 使用 ClipboardEvent 来粘贴内容
          const clipboardEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          clipboardEvent.clipboardData?.setData("text/plain", fullContent || "");
          editor.dispatchEvent(clipboardEvent);
        } else {
          console.debug("未找到编辑器元素");
        }
      }

      // 上传图片
      async function uploadFiles() {
        if (!dynamicData.images?.length) return;

        const dataTransfer = new DataTransfer();
        const files = dynamicData.images || [];

        for (let i = 0; i < files.length; i++) {
          if (i >= 9) {
            // 得到最多支持9张图片
            console.debug("最多上传9张图片");
            break;
          }

          const fileInfo = files[i];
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
            console.debug("uploaded");
          } catch (error) {
            console.error("上传文件失败:", error);
          }
        }

        if (dataTransfer.files.length > 0) {
          const uploaded = await dispatchUploadWithRetry(dataTransfer);
          console.debug(uploaded ? "文件上传操作完成" : "文件上传重试后仍未检测到预览图");
        }
      }

      // 发布动态
      async function publishDynamic() {
        const sendButtons = document.querySelectorAll("span.submit");
        const sendButton = Array.from(sendButtons).find((button) => button.textContent?.includes("发布"));

        if (sendButton) {
          if (data.isAutoPublish) {
            // 等待图片上传完成
            await new Promise((resolve) => setTimeout(resolve, 3000));
            let retryCount = 0;
            while (retryCount++ < 30) {
              const loadingText = document.querySelector(".pc-file__list-item__loading-text");
              if (!loadingText) break;
              console.debug(`等待图片上传完成，尝试 ${retryCount}/30`);
              await new Promise((resolve) => setTimeout(resolve, 1000));
            }

            console.debug("sendButton clicked");
            sendButton.dispatchEvent(new Event("click", { bubbles: true }));
          }
        } else {
          console.debug('未找到"发布"按钮');
        }
      }

      // 主流程
      try {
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
