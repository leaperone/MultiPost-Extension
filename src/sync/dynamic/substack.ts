import type { DynamicData, FileData, InjectorOutcome, SyncData } from "../common";

// Substack Notes - 支持图片和视频
export async function DynamicSubstack(data: SyncData): Promise<InjectorOutcome> {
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
      const { title, content, images, videos, tags } = data.data as DynamicData;

      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const SELECTORS = {
        trigger: 'button:has([class*="inlineComposer"]), button[type="button"][aria-label="New post"]',
        editor: 'div.tiptap.ProseMirror[contenteditable="true"], div[contenteditable="true"]',
        imageInput: 'input[type="file"][accept="image/*,.heic"]',
        videoInput: 'input[type="file"][accept="video/*"]',
        submitButton: '[data-testid="composer-post"]',
      };

      function waitForElementOptional(selector: string, timeout = 10000): Promise<Element | null> {
        return new Promise((resolve) => {
          const element = document.querySelector(selector);
          if (element) {
            resolve(element);
            return;
          }

          const observer = new MutationObserver(() => {
            const found = document.querySelector(selector);
            if (found) {
              clearTimeout(timer);
              observer.disconnect();
              resolve(found);
            }
          });

          const timer = setTimeout(() => {
            observer.disconnect();
            resolve(null);
          }, timeout);

          observer.observe(document.body, {
            childList: true,
            subtree: true,
          });
        });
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

      function findTriggerButton(): HTMLElement | null {
        const direct = document.querySelector<HTMLElement>(SELECTORS.trigger);
        if (direct) return direct;
        return (
          Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((button) =>
            /在想些什么|What's on your mind|Share something/i.test(button.textContent || ""),
          ) ?? null
        );
      }

      async function openEditorWithRetry(): Promise<HTMLElement | null> {
        for (let attempt = 1; attempt <= 3; attempt++) {
          const trigger = findTriggerButton();
          trigger?.click();
          const found = await waitForElementOptional(SELECTORS.editor, 4000);
          if (found) {
            return (
              document.querySelector<HTMLElement>('div.tiptap.ProseMirror[contenteditable="true"]') ??
              document.querySelector<HTMLElement>('div[contenteditable="true"]') ??
              (found as HTMLElement)
            );
          }
          await sleep(1000);
        }
        return null;
      }

      async function uploadMediaWithRetry(inputSelector: string, dataTransfer: DataTransfer): Promise<boolean> {
        const attachmentSelector =
          'div.tiptap.ProseMirror[contenteditable="true"] img, [class*="composerModal"] img[class*="galleryImage"], [class*="composerModal"] button[aria-label="Remove attachment"], [class*="composerModal"] video';
        for (let attempt = 1; attempt <= 4; attempt++) {
          const fileInput = (await waitForElementOptional(
            inputSelector,
            attempt === 1 ? 8000 : 2000,
          )) as HTMLInputElement | null;
          if (!fileInput) {
            await sleep(500);
            continue;
          }
          fileInput.files = dataTransfer.files;
          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));

          const attached = await waitForCondition(() => Boolean(document.querySelector(attachmentSelector)), 5000);
          if (attached) return true;
          await sleep(1000);
        }
        return false;
      }

      try {
        // 等待页面加载
        await sleep(2000);

        // 打开 Notes 编辑器（支持重试和文案回退）
        const editor = await openEditorWithRetry();
        if (!editor) {
          console.debug("未找到编辑器元素");
          return __mpFinish(true);
        }
        await sleep(500);

        // 写入正文（优先使用 execCommand insertText，不生效时回退到 paste）
        const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}`).join(" ")}` : "";
        const textContent = `${title ? `${title}\n` : ""}${content || ""}${tagSuffix}`;
        editor.focus();
        document.execCommand("selectAll", false);
        const inserted = document.execCommand("insertText", false, textContent);
        await sleep(300);
        if (!inserted && !editor.textContent?.trim() && textContent) {
          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          pasteEvent.clipboardData?.setData("text/plain", textContent);
          editor.dispatchEvent(pasteEvent);
        }
        console.debug("已填入内容");

        // 处理文件上传（图片或视频）；修复参考脚本将视频误传到 imageInput 的问题
        const hasVideos = Boolean(videos && videos.length > 0);
        const hasImages = Boolean(images && images.length > 0);

        if (hasVideos || hasImages) {
          const targetInputSelector = hasVideos ? SELECTORS.videoInput : SELECTORS.imageInput;
          const filesToUpload: FileData[] = hasVideos ? videos.slice(0, 1) : images || [];

          const dataTransfer = new DataTransfer();
          for (const file of filesToUpload) {
            try {
              console.debug("正在上传文件:", file.name);
              const response = await fetch(file.url);
              const arrayBuffer = await response.arrayBuffer();
              const uploadFile = new File([arrayBuffer], file.name, { type: file.type || "application/octet-stream" });
              dataTransfer.items.add(uploadFile);
            } catch (error) {
              console.error("获取文件失败:", error);
            }
          }

          if (dataTransfer.files.length > 0) {
            const uploaded = await uploadMediaWithRetry(targetInputSelector, dataTransfer);
            console.debug(uploaded ? "文件上传操作完成" : "文件上传重试后未检测到预览附件");
          }
        }

        // 等待内容处理
        await sleep(1000);

        // 查找发布按钮（优先使用 data-testid，回退到文本匹配）
        const sendButton =
          document.querySelector<HTMLButtonElement>(SELECTORS.submitButton) ??
          Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((btn) =>
            btn.textContent?.trim().includes("Post"),
          );

        if (sendButton) {
          console.debug("找到发布按钮");
          if (data.isAutoPublish) {
            console.debug("自动发布已启用，点击发布按钮");
            sendButton.click();
          }
        } else {
          console.debug('未找到"Post"按钮');
        }
      } catch (error) {
        console.error("Substack 发布过程中出错:", error);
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
