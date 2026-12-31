import type { DynamicData, InjectorOutcome, SyncData } from "../common";

export async function DynamicThreads(data: SyncData): Promise<InjectorOutcome> {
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

      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
      const SELECTORS = {
        trigger: 'svg[aria-label], div[role="button"][aria-label]',
        editor: 'div[contenteditable="true"][data-lexical-editor="true"]',
        fileInput: 'input[type="file"][accept*="image/avif"]',
        dialog: 'div[role="dialog"]',
      };
      const TRIGGER_PATTERNS = [
        /文本栏为空白/,
        /text field is empty/i,
        /^创建$/,
        /^建立$/,
        /^Create$/i,
        /^New post$/i,
        /^新帖子$/,
        /^新貼文$/,
      ];
      const POST_PATTERNS = [/^发布$/, /^發佈$/, /^Post$/i];

      function clickElement(element: Element): void {
        if (element instanceof HTMLElement) {
          element.click();
          return;
        }
        element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      }

      async function waitForButtonByText(
        root: ParentNode,
        patterns: RegExp[],
        timeout = 10000,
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

      function findComposeTrigger(): Element | null {
        const candidates = Array.from(document.querySelectorAll(SELECTORS.trigger));
        return (
          candidates.find((el) =>
            TRIGGER_PATTERNS.some((pattern) => pattern.test(el.getAttribute("aria-label") || "")),
          ) ?? null
        );
      }

      async function findMediaFileInput(): Promise<HTMLInputElement | null> {
        const selectors = [
          SELECTORS.fileInput,
          'input[type="file"][accept*="image/jpeg"][accept*="video/mp4"]',
          'input[type="file"][accept*="image/"][accept*="video/"]',
          'input[type="file"]',
        ];
        for (const selector of selectors) {
          const input = document.querySelector(selector) as HTMLInputElement | null;
          if (input) return input;
        }
        for (const selector of selectors) {
          const input = (await waitForElementOptional(selector, 3000)) as HTMLInputElement | null;
          if (input) return input;
        }
        return null;
      }

      function findFallbackPublishElement(root: ParentNode): HTMLElement | null {
        const publishDiv = Array.from(root.querySelectorAll("div")).find((el) => el.textContent?.trim() === "发布") as
          | HTMLElement
          | undefined;
        const nestedPublishDiv = publishDiv?.querySelector("div") as HTMLElement | null;
        if (nestedPublishDiv) return nestedPublishDiv;
        if (publishDiv) return publishDiv;

        const publishLabels = ["Post", "发布", "發佈"];
        return (
          Array.from(root.querySelectorAll<HTMLElement>('button, div[role="button"], [aria-label]')).find((el) => {
            const ariaLabel = el.getAttribute("aria-label")?.trim();
            const text = el.textContent?.trim();
            return publishLabels.includes(ariaLabel || "") || publishLabels.includes(text || "");
          }) || null
        );
      }

      function dispatchPublishShortcut(target: HTMLElement) {
        const platform = (navigator as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform;
        const isMac = platform ? platform === "macOS" : /Mac|macOS|iPhone|iPod|iPad/.test(navigator.userAgent);
        target.focus();
        target.dispatchEvent(
          new KeyboardEvent("keydown", {
            bubbles: true,
            cancelable: true,
            key: "Enter",
            code: "Enter",
            metaKey: isMac,
            ctrlKey: !isMac,
            composed: true,
          }),
        );
      }

      try {
        await waitForElementOptional("body", 15000);
        await sleep(1000);

        // 编辑器未直接展开时，查找并点击新建帖子入口（支持多语言 aria-label 和 SVG 图标）
        if (!document.querySelector(SELECTORS.editor)) {
          const trigger = findComposeTrigger();
          if (trigger) {
            clickElement(trigger);
          } else {
            const placeholder = (await waitForElementOptional(
              'div[aria-label="文本栏为空白。请输入内容，撰写新帖子。"], div[contenteditable="true"][aria-placeholder]',
              5000,
            )) as HTMLElement | null;
            placeholder?.click();
          }
        }

        const editor = ((await waitForElementOptional(SELECTORS.editor, 15000)) ||
          (await waitForElementOptional('div[contenteditable="true"][aria-placeholder]', 3000)) ||
          document.querySelector('div[contenteditable="true"]')) as HTMLElement | null;
        if (!editor) {
          console.error("未找到编辑器元素");
          return __mpFinish(true);
        }

        editor.focus();

        const mediaFiles = [...(images || []), ...(videos || [])].slice(0, 20);
        const requestedMediaCount = mediaFiles.length;
        let attachedMediaCount = 0;
        if (mediaFiles.length > 0) {
          const fileInput = await findMediaFileInput();

          if (!fileInput) {
            console.error("media requested but upload input not found");
          } else {
            const dataTransfer = new DataTransfer();
            for (const media of mediaFiles) {
              try {
                const response = await fetch(media.url);
                if (!response.ok) {
                  throw new Error(`Failed to fetch media "${media.name}": ${response.status} ${response.statusText}`);
                }
                const blob = await response.blob();
                const file = new File([blob], media.name, { type: media.type });
                dataTransfer.items.add(file);
              } catch (error) {
                console.error("获取媒体文件失败:", error);
              }
            }

            if (dataTransfer.files.length === 0) {
              console.error("media requested but upload could not be performed");
            } else {
              try {
                fileInput.files = dataTransfer.files;
                fileInput.dispatchEvent(new Event("change", { bubbles: true }));
                fileInput.dispatchEvent(new Event("input", { bubbles: true }));
                attachedMediaCount = dataTransfer.files.length;
                await sleep(1000);
              } catch (error) {
                console.error("media upload could not be performed:", error);
              }
            }
          }
        }

        editor.focus();
        const pasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}`).join(" ")}` : "";
        pasteEvent.clipboardData?.setData("text/plain", `${title ? `${title}\n` : ""}${content || ""}${tagSuffix}`);
        editor.dispatchEvent(pasteEvent);

        console.debug("成功填入Threads内容和媒体");

        // Wait briefly before trying to publish.
        await sleep(mediaFiles.length > 0 ? 5000 : 1000);
        if (data.isAutoPublish && requestedMediaCount > 0 && attachedMediaCount !== requestedMediaCount) {
          console.error(
            `only ${attachedMediaCount} of ${requestedMediaCount} requested media attached; skipping auto-publish to avoid an incomplete post`,
          );
          return __mpFinish(true);
        }
        if (data.isAutoPublish) {
          const dialog = document.querySelector(SELECTORS.dialog);
          const scope: ParentNode = dialog ?? document;
          const publishButton =
            (await waitForButtonByText(scope, POST_PATTERNS, 10000)) ?? findFallbackPublishElement(scope);
          if (publishButton) {
            let attempts = 0;
            while (publishButton.getAttribute("aria-disabled") === "true" && attempts < 10) {
              await sleep(1000);
              attempts++;
            }
            publishButton.click();
          } else {
            dispatchPublishShortcut(editor);
            console.log("已触发 Threads 发布快捷键");
          }
        }
      } catch (error) {
        console.error("填入Threads内容或上传媒体时出错:", error);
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
