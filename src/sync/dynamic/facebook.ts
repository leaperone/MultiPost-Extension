import type { DynamicData, InjectorOutcome, SyncData } from "../common";

// 允许发布图文和视频
export async function DynamicFacebook(data: SyncData): Promise<InjectorOutcome> {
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
      console.log("Facebook 函数被调用");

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
        const { title, content, images, videos, tags } = data.data as DynamicData;

        // 等待页面加载完成
        await waitForElement("body");
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 查找创建帖子按钮并触发点击事件
        const createPostButton =
          document.querySelector('div[aria-label="创建帖子"]') ||
          document.querySelector('div[aria-label="Create a post"]') ||
          document.querySelector('div[aria-label="建立貼文"]');

        console.debug("createPostButton", createPostButton);
        if (!createPostButton) {
          console.debug("未找到创建帖子按钮");
          return __mpFinish(true);
        }

        // 查找并点击照片/视频或"在想些什么"按钮
        const spans = createPostButton.querySelectorAll("span");
        console.debug("spans", spans);
        const photoButton = Array.from(spans).find(
          (span) =>
            span.textContent?.includes("照片/视频") ||
            span.textContent?.includes("Photo/video") ||
            span.textContent?.includes("相片／影片") ||
            span.textContent?.includes("在想些什么") ||
            span.textContent?.includes("在想些什麼") ||
            span.textContent?.includes("What's on your mind") ||
            span.textContent?.includes("分享你的新鲜事吧") ||
            span.textContent?.includes("分享您的新鲜事吧"),
        );

        if (!photoButton) {
          console.error("未找到照片/视频按钮");
          return __mpFinish(true);
        }
        photoButton.click();
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 等待编辑器出现
        await waitForElement(
          'div[contenteditable="true"][role="textbox"][spellcheck="true"][tabindex="0"][data-lexical-editor="true"]',
        );

        // 查找并填写帖子内容
        const editors = document.querySelectorAll(
          'div[contenteditable="true"][role="textbox"][spellcheck="true"][tabindex="0"][data-lexical-editor="true"]',
        );
        console.debug("qlEditors", editors);

        const editor = Array.from(editors).find((el) => {
          const placeholder = el.getAttribute("aria-placeholder");
          console.debug("ariaPlaceholder", placeholder);
          return (
            placeholder?.includes("在想些什么") ||
            placeholder?.includes("在想些什麼") ||
            placeholder?.includes("What's on your mind") ||
            placeholder?.includes("分享你的新鲜事吧") ||
            placeholder?.includes("分享您的新鲜事吧")
          );
        }) as HTMLElement;

        console.debug("qlEditor", editor);
        if (!editor) {
          console.debug("未找到编辑器元素");
          return __mpFinish(true);
        }

        // 填写内容
        editor.focus();
        const pasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}`).join(" ")}` : "";
        const textContent = `${title ? `${title}\n` : ""}${content || ""}${tagSuffix}`;
        pasteEvent.clipboardData?.setData("text/plain", textContent);
        editor.dispatchEvent(pasteEvent);

        // 上传文件
        const mediaFiles = [...(images || []), ...(videos || [])];
        if (mediaFiles.length > 0) {
          const fileInputs = document.querySelectorAll(
            'input[type="file"][accept^="image/*,image/heif,image/heic,video/*,video/mp4,video/x-m4v,video/x-matroska,.mkv"]',
          );
          console.debug("fileInputs", fileInputs);

          if (!fileInputs || fileInputs.length === 0) {
            console.debug("未找到文件输入元素");
            return __mpFinish(true);
          }

          // 使用最后一个 file input
          const fileInput = fileInputs[fileInputs.length - 1] as HTMLInputElement;
          const dataTransfer = new DataTransfer();

          for (const media of mediaFiles) {
            console.debug("try upload file", media);
            try {
              const response = await fetch(media.url);
              const arrayBuffer = await response.arrayBuffer();
              const file = new File([arrayBuffer], media.name, { type: media.type });
              dataTransfer.items.add(file);
            } catch (error) {
              console.error("获取文件失败:", error);
            }
          }

          fileInput.files = dataTransfer.files;
          const changeEvent = new Event("change", { bubbles: true });
          fileInput.dispatchEvent(changeEvent);
          const inputEvent = new Event("input", { bubbles: true });
          fileInput.dispatchEvent(inputEvent);

          console.debug("文件上传操作完成");
        }

        // 等待上传完成
        await new Promise((resolve) => setTimeout(resolve, 3000));

        // 查找发布按钮
        const sendButton =
          document.querySelector('div[aria-label="发帖"]') ||
          document.querySelector('div[aria-label="Post"]') ||
          document.querySelector('div[aria-label="發佈"]');

        console.debug("sendButton", sendButton);
        if (sendButton) {
          if (data.isAutoPublish) {
            console.debug("自动发布：点击发布按钮");
            sendButton.dispatchEvent(new Event("click", { bubbles: true }));
          } else {
            console.debug("帖子准备就绪，等待手动发布");
          }
        } else {
          console.debug("未找到'发送'按钮");
        }
      } catch (error) {
        console.error("FacebookDynamic 发布过程中出错:", error);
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
