import type { DynamicData, InjectorOutcome, SyncData } from "../common";

// 不支持发布视频
export async function DynamicBilibili(data: SyncData): Promise<InjectorOutcome> {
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
      // injectFunction 是被 chrome.scripting.executeScript 序列化注入的，
      // 闭包外的 import 不会随之带过去，所以工具函数必须就地声明。

      class BilibiliFillError extends Error {
        constructor(message: string) {
          super(message);
          this.name = "BilibiliFillError";
        }
      }

      function waitForElement(selector: string, timeout = 10000): Promise<Element> {
        return new Promise((resolve, reject) => {
          const exist = document.querySelector(selector);
          if (exist) {
            resolve(exist);
            return;
          }
          const observer = new MutationObserver(() => {
            const found = document.querySelector(selector);
            if (found) {
              observer.disconnect();
              resolve(found);
            }
          });
          observer.observe(document.body, { childList: true, subtree: true });
          setTimeout(() => {
            observer.disconnect();
            reject(new BilibiliFillError(`元素 "${selector}" 在 ${timeout}ms 内未出现`));
          }, timeout);
        });
      }

      async function checkImageUploadCompletion(
        expectedNewCount: number,
        initialCount: number,
        maxAttempts = 40,
        interval = 500,
      ): Promise<void> {
        const __mpRun = async () => {
          console.info("[MultiPost:step]", "上传图片…");
          for (let attempt = 0; attempt < maxAttempts; attempt++) {
            const currentSuccessCount = document.querySelectorAll("div.bili-pics-uploader__item.success").length;
            const newlyUploadedCount = currentSuccessCount - initialCount;
            if (newlyUploadedCount === expectedNewCount) {
              return;
            }
            await new Promise((resolve) => setTimeout(resolve, interval));
          }
          const finalSuccessCount = document.querySelectorAll("div.bili-pics-uploader__item.success").length;
          const actualNew = finalSuccessCount - initialCount;
          throw new BilibiliFillError(`图片上传未完成：预期新增 ${expectedNewCount} 张，实际新增 ${actualNew} 张`);
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("media_upload", __mpRun, "succeeded");
        return __mpRun();
      }

      function normalizeDraftText(value: string): string {
        return value.replace(/\u200b|\u200c|\u200d|\ufeff/gu, "").trim();
      }

      function readComposerBody(editor: HTMLDivElement): string {
        return normalizeDraftText(editor.innerText || editor.textContent || "");
      }

      function findTitleInput(): HTMLInputElement | null {
        return (
          document.querySelector<HTMLInputElement>(
            'input[maxlength="20"][placeholder="好的标题更容易获得支持，选填20字"]',
          ) ?? document.querySelector<HTMLInputElement>("input.bili-dyn-publishing__title__input")
        );
      }

      function assertComposerPristine(editor: HTMLDivElement): void {
        if (readComposerBody(editor)) {
          throw new BilibiliFillError("检测到 B站动态编辑器已有正文，原稿已保留。请使用全新的空白编辑框发布。");
        }
        if (editor.querySelector("img, video, iframe")) {
          throw new BilibiliFillError("检测到 B站动态编辑器已有富文本内容，原稿已保留。请使用全新的空白编辑框发布。");
        }
        const titleInput = findTitleInput();
        if (titleInput && normalizeDraftText(titleInput.value)) {
          throw new BilibiliFillError("检测到 B站动态编辑器已有标题，原稿已保留。请使用全新的空白编辑框发布。");
        }
        const uploadRoot = document.querySelector("div.bili-dyn-publishing__image-upload");
        const scope = uploadRoot ?? document;
        for (const item of scope.querySelectorAll("div.bili-pics-uploader__item")) {
          if (item.classList.contains("bili-pics-uploader__add")) continue;
          throw new BilibiliFillError(
            "检测到 B站动态编辑器已有图片或上传任务，原稿已保留。请使用全新的空白编辑框发布。",
          );
        }
        if ([...scope.querySelectorAll<HTMLInputElement>('input[type="file"]')].some((input) => input.files?.length)) {
          throw new BilibiliFillError("检测到 B站动态编辑器已有待上传文件，原稿已保留。请使用全新的空白编辑框发布。");
        }
        if (uploadRoot && /上传中|处理中|上传失败|上传错误/u.test(uploadRoot.textContent ?? "")) {
          throw new BilibiliFillError(
            "检测到 B站动态编辑器已有图片或上传任务，原稿已保留。请使用全新的空白编辑框发布。",
          );
        }
      }

      async function pasteEditorText(editor: HTMLDivElement, text: string): Promise<void> {
        const __mpRun = async () => {
          editor.focus();
          const selection = window.getSelection();
          const range = document.createRange();
          range.selectNodeContents(editor);
          selection?.removeAllRanges();
          selection?.addRange(range);
          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          pasteEvent.clipboardData?.setData("text/plain", text);
          editor.dispatchEvent(pasteEvent);
          await new Promise((resolve) => setTimeout(resolve, 200));
          if (editor.innerText.replace(/\u200b/g, "").trim() !== text.trim()) {
            editor.textContent = text;
            editor.dispatchEvent(
              new InputEvent("input", {
                bubbles: true,
                cancelable: true,
                inputType: "insertText",
                data: text,
              }),
            );
            await new Promise((resolve) => setTimeout(resolve, 200));
          }
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("text_fill", __mpRun, "succeeded");
        return __mpRun();
      }

      try {
        const { content, images, title, tags } = data.data as DynamicData;

        const editor = (await waitForElement(
          'div[placeholder="有什么想和大家分享的？"][contenteditable="true"]',
        )) as HTMLDivElement;

        assertComposerPristine(editor);

        const tagSuffix = tags && tags.length > 0 ? ` ${tags.map((t) => `#${t}#`).join(" ")}` : "";
        const finalContent = `${content || ""}${tagSuffix}`;

        console.info("[MultiPost:step]", "填写标题和正文…");
        await pasteEditorText(editor, finalContent);

        if (title) {
          await waitForElement(
            'input[maxlength="20"][placeholder="好的标题更容易获得支持，选填20字"], input.bili-dyn-publishing__title__input',
          );
          const titleInput = findTitleInput();
          if (!titleInput) {
            throw new BilibiliFillError("未找到 B站动态标题输入框");
          }
          const normalizedTitle = title.slice(0, 20);
          titleInput.focus();
          Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(titleInput, normalizedTitle);
          titleInput.dispatchEvent(new Event("input", { bubbles: true }));
          titleInput.dispatchEvent(new Event("change", { bubbles: true }));
        }

        const uploadModule = document.querySelector("div.bili-dyn-publishing__image-upload") as HTMLDivElement | null;
        if (uploadModule) uploadModule.style.display = "block";

        if (images && images.length > 0) {
          const imageData: File[] = [];
          for (const file of images) {
            const response = await fetch(file.url);
            if (!response.ok) {
              throw new BilibiliFillError(`HTTP ${response.status} for ${file.name}`);
            }
            const blob = await response.blob();
            imageData.push(new File([blob], file.name, { type: file.type || blob.type }));
          }

          const initialSuccessCount = document.querySelectorAll("div.bili-pics-uploader__item.success").length;
          window.postMessage({ type: "BILIBILI_DYNAMIC_UPLOAD_IMAGES", files: imageData }, "*");
          await checkImageUploadCompletion(images.length, initialSuccessCount);
        }

        console.info("[MultiPost:step]", "检查填充结果…");
        if (editor.innerText.replace(/\u200b/g, "").trim() !== finalContent.trim()) {
          throw new BilibiliFillError("正文校验失败");
        }

        if (data.isAutoPublish === true) {
          const publishButton = document.querySelector(
            "div.bili-dyn-publishing__action.launcher",
          ) as HTMLDivElement | null;
          if (!publishButton) {
            throw new BilibiliFillError("未找到发布按钮");
          }
          publishButton.click();
          // Allow publish APIs / navigation to complete; reloading discards receipt URLs.
          await new Promise((resolve) => setTimeout(resolve, 2500));
        }
      } catch (error) {
        if (error instanceof BilibiliFillError) {
          console.error(error.message);
          throw error;
        }
        console.error("B 站动态发布失败:", error);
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
