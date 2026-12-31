import type { DynamicData, InjectorOutcome, SyncData } from "../common";

export async function DynamicInstagram(data: SyncData): Promise<InjectorOutcome> {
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
      console.log("Instagram 函数被调用");

      const SELECTORS = {
        createPost: 'svg[aria-label="新帖子"], svg[aria-label="New post"], svg[aria-label="新貼文"]',
        legacyCreatePost: 'svg[aria-label="帖子"], svg[aria-label="Post"], svg[aria-label="貼文"]',
        dialog: 'div[role="dialog"]',
        fileInput: 'input[type="file"]',
        editor:
          'div[contenteditable="true"][role="textbox"][spellcheck="true"][tabindex="0"][data-lexical-editor="true"]',
      };
      const NEXT_PATTERNS = [/^继续$/, /^下一步$/, /^Next$/i];
      const SHARE_PATTERNS = [/^分享$/, /^Share$/i];
      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

      function waitForElementWithTimeout(selector: string, timeout = 15000): Promise<Element | null> {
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

      async function waitForButtonByText(
        root: ParentNode,
        patterns: RegExp[],
        timeout = 15000,
      ): Promise<HTMLElement | null> {
        const deadline = Date.now() + timeout;
        while (Date.now() < deadline) {
          const button = Array.from(root.querySelectorAll<HTMLElement>('button, div[role="button"]')).find((el) => {
            const text = (el.textContent || "").trim();
            return patterns.some((pattern) => pattern.test(text));
          });
          if (button) return button;
          await sleep(300);
        }
        return null;
      }

      function clickElement(element: Element): void {
        if (element instanceof HTMLElement) {
          element.click();
          return;
        }
        element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      }

      function hasMediaStepAdvanced(initialDialogLabel: string | null): boolean {
        const dialog = document.querySelector(SELECTORS.dialog);
        if (!dialog) return false;
        if (dialog.getAttribute("aria-label") !== initialDialogLabel) return true;
        return Boolean(
          Array.from(dialog.querySelectorAll('button, div[role="button"]')).find((el) =>
            NEXT_PATTERNS.some((pattern) => pattern.test((el.textContent || "").trim())),
          ),
        );
      }

      async function uploadMediaWithRetry(dataTransfer: DataTransfer): Promise<boolean> {
        const initialDialogLabel = document.querySelector(SELECTORS.dialog)?.getAttribute("aria-label") ?? null;
        for (let attempt = 1; attempt <= 5; attempt++) {
          const dialog = document.querySelector(SELECTORS.dialog);
          const fileInput = (dialog?.querySelector(SELECTORS.fileInput) ??
            document.querySelector(SELECTORS.fileInput)) as HTMLInputElement | null;
          if (!fileInput) {
            await sleep(500);
            continue;
          }
          fileInput.files = dataTransfer.files;
          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));

          const deadline = Date.now() + 8000;
          while (Date.now() < deadline) {
            if (hasMediaStepAdvanced(initialDialogLabel)) return true;
            await sleep(300);
          }
        }
        return false;
      }

      async function clickNextStep(): Promise<boolean> {
        const dialog = document.querySelector(SELECTORS.dialog);
        if (!dialog) return false;
        const nextButton = await waitForButtonByText(dialog, NEXT_PATTERNS, 15000);
        if (!nextButton) return false;
        nextButton.click();
        await sleep(3000);
        return true;
      }

      try {
        const { title, content, images, videos, tags } = data.data as DynamicData;

        // 等待页面加载完成
        await waitForElementWithTimeout("body");
        await sleep(1000);

        // 查找并点击"新帖子"按钮
        const createPostButton = document.querySelector(SELECTORS.createPost);
        if (!createPostButton) {
          console.debug("未找到创建帖子按钮");
          return __mpFinish(true);
        }
        console.debug("createPostButton", createPostButton);
        clickElement(createPostButton);

        // 仅在弹窗未自动打开时点击旧版"帖子"二级菜单项
        const dialogOpened = await waitForElementWithTimeout(SELECTORS.dialog, 5000);
        if (!dialogOpened) {
          const postTypeButton = document.querySelector(SELECTORS.legacyCreatePost);
          if (postTypeButton) {
            console.debug("postTypeButton", postTypeButton);
            clickElement(postTypeButton);
            await sleep(1000);
          }
        }

        // 上传媒体文件（图片和视频）并推进两步"下一步"
        const mediaFiles = [...(images || []), ...(videos || [])];
        if (mediaFiles.length > 0) {
          const dataTransfer = new DataTransfer();
          for (const media of mediaFiles) {
            console.debug("尝试上传文件", media);
            try {
              const response = await fetch(media.url);
              const arrayBuffer = await response.arrayBuffer();
              const file = new File([arrayBuffer], media.name, { type: media.type });
              dataTransfer.items.add(file);
            } catch (error) {
              console.error("获取文件失败:", error);
            }
          }

          if (dataTransfer.files.length === 0) {
            console.debug("媒体文件读取失败，终止流程");
            return __mpFinish(true);
          }

          const uploaded = await uploadMediaWithRetry(dataTransfer);
          if (!uploaded) {
            console.debug("媒体文件上传未生效，终止流程");
            return __mpFinish(true);
          }
          console.debug("媒体文件上传操作完成");

          if (!(await clickNextStep()) || !(await clickNextStep())) {
            console.debug("未找到继续/下一步按钮");
            return __mpFinish(true);
          }
        }

        // 输入帖子内容
        const editorFound = await waitForElementWithTimeout(SELECTORS.editor);
        if (!editorFound) {
          console.debug("未找到编辑器元素");
          return __mpFinish(true);
        }
        const captionEditors = document.querySelectorAll(SELECTORS.editor);
        const captionEditor = (Array.from(captionEditors).find((el) => {
          const placeholder = el.getAttribute("aria-placeholder");
          console.debug("ariaPlaceholder", placeholder);
          return (
            placeholder?.includes("输入配文") ||
            placeholder?.includes("输入说明文字") ||
            placeholder?.includes("撰寫說明文字") ||
            placeholder?.includes("Write a caption")
          );
        }) ?? captionEditors[captionEditors.length - 1]) as HTMLElement | undefined;

        console.debug("captionEditor", captionEditor);
        if (!captionEditor) {
          console.debug("未找到编辑器元素");
          return __mpFinish(true);
        }

        captionEditor.focus();
        const pasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}`).join(" ")}` : "";
        const captionContent = `${title ? `${title}\n` : ""}${content || ""}${tagSuffix}`;
        pasteEvent.clipboardData?.setData("text/plain", captionContent);
        captionEditor.dispatchEvent(pasteEvent);

        await sleep(2000);
        captionEditor.blur();
        await sleep(2000);

        // 查找并点击"分享"按钮
        const createPostDialog =
          document.querySelector('div[aria-label="创建新帖子"][role="dialog"]') ||
          document.querySelector('div[aria-label="建立新貼文"][role="dialog"]') ||
          document.querySelector('div[aria-label="Create new post"][role="dialog"]') ||
          document.querySelector(SELECTORS.dialog);

        console.debug("createPostDialog", createPostDialog);
        const shareScope: ParentNode = createPostDialog ?? document;
        const shareButton = await waitForButtonByText(shareScope, SHARE_PATTERNS, 10000);

        console.debug("shareButton", shareButton);
        if (!shareButton) {
          console.debug("未找到分享按钮");
          return __mpFinish(true);
        }

        if (data.isAutoPublish) {
          console.debug("自动发布：点击分享按钮");
          shareButton.click();
        } else {
          console.debug("帖子准备就绪，等待手动发布");
        }
      } catch (error) {
        console.error("InstagramDynamic 发布过程中出错:", error);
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
