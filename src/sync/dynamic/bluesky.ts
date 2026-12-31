import type { DynamicData, InjectorOutcome, SyncData } from "../common";

// 不支持发布视频
export async function DynamicBluesky(data: SyncData): Promise<InjectorOutcome> {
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

      function findPublishButton(): HTMLButtonElement | null {
        const publishButton = document.querySelector(
          'button[aria-label="Publish post"]:not(:disabled)',
        ) as HTMLButtonElement | null;
        if (publishButton) return publishButton;

        const publishLabels = ["Publish", "Post", "发布", "发布帖子", "发布帖文", "發佈", "發佈帖子", "發佈貼文"];
        return (
          Array.from(document.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")).find((button) => {
            const ariaLabel = button.getAttribute("aria-label")?.trim();
            const text = button.textContent?.trim();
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
        const { content, images, title } = data.data as DynamicData;

        await new Promise((resolve) => setTimeout(resolve, 3000));

        // 撰写按钮:优先参考脚本的多语言 aria-label（含繁体「撰寫新帖文」），回退到 data-testid 与补充文案
        const refComposeLabels = ["撰寫新帖文", "新帖文", "Compose new post", "New post"];
        const mpComposeLabels = ["撰写新帖文", "撰寫新貼文"];
        let newPostButton: HTMLButtonElement | null = null;
        for (const label of refComposeLabels) {
          const btn = document.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null;
          if (btn) {
            newPostButton = btn;
            break;
          }
        }
        if (!newPostButton) {
          newPostButton = document.querySelector('button[data-testid="composeFAB"]') as HTMLButtonElement | null;
        }
        if (!newPostButton) {
          for (const label of mpComposeLabels) {
            const btn = document.querySelector(`button[aria-label="${label}"]`) as HTMLButtonElement | null;
            if (btn) {
              newPostButton = btn;
              break;
            }
          }
        }
        if (newPostButton) {
          newPostButton.click();
        } else {
          console.log("未找到撰写新帖文按钮");
          return __mpFinish(true);
        }

        // 处理输入

        const contentInput = (await waitForElement('div[contenteditable="true"]')) as HTMLDivElement;
        contentInput.focus();
        const fullText = title ? `${title}\n${content}` : content || "";
        contentInput.textContent = fullText;
        contentInput.dispatchEvent(new Event("input", { bubbles: true }));
        contentInput.dispatchEvent(new Event("change", { bubbles: true }));
        if (fullText.trim() && (contentInput.textContent || "").trim() !== fullText.trim()) {
          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          pasteEvent.clipboardData?.setData("text/plain", fullText);
          contentInput.dispatchEvent(pasteEvent);
        }
        console.log("内容已输入:", content);

        const limitedImages = images.slice(0, 4);
        if (limitedImages.length > 0) {
          const imageData = [];
          for (const file of limitedImages) {
            const response = await fetch(file.url);
            const blob = await response.blob();
            const imageFile = new File([blob], file.name, { type: file.type });
            console.log(`文件: ${imageFile.name} ${imageFile.type} ${imageFile.size}`);
            imageData.push(imageFile);
          }
          await new Promise((resolve) => setTimeout(resolve, 1000));

          window.postMessage({ type: "BLUESKY_IMAGE_UPLOAD", images: imageData }, "*");
        }

        // 发布动态
        if (data.isAutoPublish) {
          const maxAttempts = 3;
          for (let attempt = 0; attempt < maxAttempts; attempt++) {
            const publishButton = findPublishButton();
            if (publishButton) {
              publishButton.click();
              console.log("已点击发布按钮");
              await new Promise((resolve) => setTimeout(resolve, 3000));
              window.location.reload();
              return __mpFinish(true);
            }
            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
          dispatchPublishShortcut(contentInput);
          console.log("已触发 Bluesky 发布快捷键");
        }
      } catch (error) {
        console.error("bluesky 发布过程中出错:", error);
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
