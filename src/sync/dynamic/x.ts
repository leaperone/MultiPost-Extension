import type { DynamicData, InjectorOutcome, SyncData } from "../common";

export async function DynamicX(data: SyncData): Promise<InjectorOutcome> {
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
      const SELECTORS = {
        editor: 'textarea[aria-multiline="true"], div[data-contents="true"]',
        postButton: 'button[data-slot="xds-button"]',
        fileInput: 'input[type="file"]',
      };

      function setNativeInputValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
        const prototype =
          element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
        if (setter) {
          setter.call(element, value);
        } else {
          element.value = value;
        }
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }

      function findPostButton(scope: ParentNode): HTMLButtonElement | null {
        const xdsButtons = Array.from(scope.querySelectorAll<HTMLButtonElement>(SELECTORS.postButton));
        const matchedXds =
          xdsButtons.find((button) => button.className.includes("bg-btn-primary")) ??
          xdsButtons.find((button) => /^(post|发帖|發佈|发布)$/i.test((button.innerText || "").trim()));
        if (matchedXds) return matchedXds;

        return (
          Array.from(scope.querySelectorAll<HTMLButtonElement>("button")).find(
            (button) =>
              button.textContent?.includes("发帖") ||
              button.textContent?.includes("Post") ||
              button.textContent?.includes("發佈"),
          ) ?? null
        );
      }

      function findComposerContainer(editor: Element): HTMLElement {
        let parent = editor.parentElement;
        while (parent && parent !== document.body) {
          if (findPostButton(parent)) return parent;
          parent = parent.parentElement;
        }
        return document.body;
      }

      try {
        // 等待编辑器元素出现（兼容新版 textarea 与旧版 Draft.js contenteditable）
        const editor = (await waitForElement(SELECTORS.editor, 15000).catch(() => null)) as HTMLElement | null;
        if (!editor) {
          console.debug("未找到编辑器元素");
          return __mpFinish(true);
        }
        await sleep(1000);

        // 填写文本(X 上 tag 直接用空格隔开的 #tag,无尾巴)
        const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}`).join(" ")}` : "";
        const combinedText = `${title ? `${title}\n` : ""}${content || ""}${tagSuffix}`;
        editor.focus();
        if (editor instanceof HTMLTextAreaElement) {
          setNativeInputValue(editor, combinedText);
          await sleep(300);
        } else {
          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          pasteEvent.clipboardData?.setData("text/plain", combinedText);
          editor.dispatchEvent(pasteEvent);
        }

        const composerContainer = findComposerContainer(editor);

        // 处理媒体上传（图片和视频）
        const mediaFiles = [...(images || []), ...(videos || [])];
        if (mediaFiles.length > 0) {
          const fileInput = (composerContainer.querySelector(SELECTORS.fileInput) ??
            document.querySelector(SELECTORS.fileInput)) as HTMLInputElement | null;
          if (!fileInput) {
            console.debug("未找到文件输入元素");
            return __mpFinish(true);
          }

          const dataTransfer = new DataTransfer();

          // 上传文件（最多4个），优先 blob 读取并回退到 arrayBuffer
          for (const fileInfo of mediaFiles.slice(0, 4)) {
            console.debug("try upload file", fileInfo);
            let file: File;
            try {
              const response = await fetch(fileInfo.url);
              if (!response.ok) throw new Error(`HTTP ${response.status}`);
              const blob = await response.blob();
              file = new File([blob], fileInfo.name, { type: fileInfo.type || blob.type });
            } catch {
              const response = await fetch(fileInfo.url);
              if (!response.ok) throw new Error(`HTTP ${response.status}`);
              const arrayBuffer = await response.arrayBuffer();
              file = new File([arrayBuffer], fileInfo.name, { type: fileInfo.type });
            }
            console.log("file", file);
            dataTransfer.items.add(file);
          }

          fileInput.files = dataTransfer.files;
          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));

          console.debug("文件上传操作完成");
        }

        // 判断是否自动发布
        if (!data.isAutoPublish) return __mpFinish(true);

        // 等待一段时间确保文件上传完成
        await sleep(3000);

        // 查找发布按钮（优先限定在当前编辑容器内）
        const publishButton = findPostButton(composerContainer);
        console.debug("sendButton", publishButton);

        if (publishButton) {
          let attempts = 0;
          while (publishButton.disabled && attempts < 10) {
            await sleep(3000);
            attempts++;
            console.debug(`Waiting for send button to be enabled. Attempt ${attempts}/10`);
          }

          if (publishButton.disabled) {
            console.debug("Send button is still disabled after 10 attempts");
            return __mpFinish(true);
          }

          console.debug("sendButton clicked");
          publishButton.click();
          return __mpFinish(true);
        }

        // 如果没找到发布按钮，尝试使用快捷键发布
        console.debug("未找到'发送'按钮");
        const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform;
        const isMac = platform ? platform === "macOS" : /Mac|macOS|iPhone|iPod|iPad/.test(navigator.userAgent);
        const keyEvent = new KeyboardEvent("keydown", {
          bubbles: true,
          cancelable: true,
          key: "Enter",
          code: "Enter",
          keyCode: 13,
          which: 13,
          metaKey: isMac,
          ctrlKey: !isMac,
          composed: true,
        });

        editor.focus();
        editor.dispatchEvent(keyEvent);
        console.debug(`${isMac ? "CMD" : "CTRL"}+Enter 事件触发完成`);
      } catch (error) {
        console.error("X 发布过程中出错:", error);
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
