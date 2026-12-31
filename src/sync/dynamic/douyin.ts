import type { DynamicData, InjectorOutcome, SyncData } from "../common";

// 优先发布图文
export async function DynamicDouyin(data: SyncData): Promise<InjectorOutcome> {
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
      const { title, content, images, tags } = data.data as DynamicData;
      const report = (step: string, outcome: string, reasonCode?: string): void => {
        try {
          const mark = (globalThis as { __mpMark?: (step: string, outcome: string, reasonCode?: string) => void })
            .__mpMark;
          if (typeof mark === "function") mark(step, outcome, reasonCode);
        } catch {
          /* Telemetry must not break publishing. */
        }
      };
      // 辅助函数：等待元素出现
      function waitForElement(selector: string, timeout = 10000): Promise<Element> {
        return new Promise((resolve, reject) => {
          let settled = false;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const element = document.querySelector(selector);
          if (element) {
            settled = true;
            resolve(element);
            return;
          }

          const finish = (found: Element) => {
            if (settled) return;
            settled = true;
            if (timer !== undefined) clearTimeout(timer);
            observer.disconnect();
            resolve(found);
          };

          const observer = new MutationObserver(() => {
            const element = document.querySelector(selector);
            if (element) {
              finish(element);
            }
          });

          observer.observe(document.body, {
            childList: true,
            subtree: true,
          });

          timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            observer.disconnect();
            const step = selector.includes("file")
              ? "media_upload"
              : /input|textarea|editor|contenteditable/i.test(selector)
                ? "text_fill"
                : "page_open";
            report(step, "failed", "element_not_found");
            reject(new Error(`Element with selector "${selector}" not found within ${timeout}ms`));
          }, timeout);
        });
      }

      function waitForUploadedImages(expected: number, timeout = 30000): Promise<void> {
        const __mpRun = async () => {
          const started = Date.now();
          console.info("[MultiPost:step]", "等待图片处理…");
          const visible = (element: Element): element is HTMLElement => {
            if (!(element instanceof HTMLElement)) return false;
            const rect = element.getBoundingClientRect();
            const style = getComputedStyle(element);
            return rect.width > 0 && rect.height > 0 && style.visibility !== "hidden" && style.display !== "none";
          };
          return new Promise<void>((resolve, reject) => {
            const check = () => {
              const scope = document.querySelector('[class^="form-container-"]');
              const errors = scope
                ? Array.from(
                    scope.querySelectorAll(
                      '[role="alert"], [class*="upload-error"], [class*="uploadError"], [class*="error-tip"]',
                    ),
                  )
                    .filter(visible)
                    .filter((element) => !element.closest('[contenteditable="true"]'))
                : [];
              if (errors.some((element) => /上传失败|上传错误/u.test(element.innerText))) {
                reject(new Error("抖音图片上传失败，请检查平台提示后重试。"));
                return;
              }
              const previews = scope
                ? Array.from(scope.querySelectorAll<HTMLImageElement>('div[class^="img-"] > img'))
                    .filter(visible)
                    .filter((image) => {
                      try {
                        const url = new URL(image.currentSrc || image.src, location.href);
                        return (
                          url.protocol === "https:" &&
                          /^(?:p\d+-)?creator-media-private\.douyin\.com$/u.test(url.hostname)
                        );
                      } catch {
                        return false;
                      }
                    })
                : [];
              if (previews.length > expected) {
                reject(new Error(`抖音图片数量与本次内容不一致（${previews.length}/${expected}），请手动核对。`));
                return;
              }
              const completed = previews.filter(
                (image) => image.complete && image.naturalWidth > 0 && image.naturalHeight > 0,
              ).length;
              if (completed === expected) {
                resolve();
                return;
              }
              if (Date.now() - started >= timeout) {
                report("media_upload", "timed_out", "wait_timeout");
                reject(new Error(`抖音图片上传尚未完成（${completed}/${expected}），请检查网络或平台提示后重试。`));
                return;
              }
              setTimeout(check, 200);
            };
            check();
          });
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return __mp("media_upload", __mpRun, "succeeded");
        return __mpRun();
      }

      if (!images || images.length === 0) {
        throw new Error("抖音图文至少需要一张图片，请先添加图片。");
      }

      await waitForElement('input[type="file"]');
      await new Promise((resolve) => setTimeout(resolve, 1000));

      const semiTabs = document.querySelector(".semi-tabs.semi-tabs-top");
      if (!semiTabs || !semiTabs.previousElementSibling) {
        throw new Error("未找到抖音发布类型入口，请确认页面已加载。");
      }
      const tabsDiv = semiTabs.previousElementSibling.querySelectorAll("div");
      const publishTab = Array.from(tabsDiv).find((e) => e.textContent?.trim() === "发布图文");
      if (!publishTab) {
        throw new Error("未找到抖音图文发布入口。");
      }
      (publishTab as HTMLDivElement).click();
      await new Promise((resolve) => setTimeout(resolve, 1000));

      const fileInput = document.querySelector(
        'input[accept="image/png,image/jpeg,image/jpg,image/bmp,image/webp,image/tif"]',
      ) as HTMLInputElement;
      if (!fileInput) throw new Error("未找到抖音图片上传控件。");

      const dataTransfer = new DataTransfer();
      for (const fileInfo of images) {
        console.info("[MultiPost:step]", "上传图片…");
        const response = await fetch(fileInfo.url);
        if (!response.ok) throw new Error(`图片下载失败（HTTP ${response.status}）。`);
        const blob = await response.blob();
        if (blob.size === 0) throw new Error("图片下载为空。");
        const file = new File([blob], fileInfo.name, { type: fileInfo.type });
        dataTransfer.items.add(file);
      }
      fileInput.files = dataTransfer.files;
      const changeEvent = new Event("change", { bubbles: true });
      fileInput.dispatchEvent(changeEvent);
      const inputEvent = new Event("input", { bubbles: true });
      fileInput.dispatchEvent(inputEvent);
      await waitForUploadedImages(images.length);

      await waitForElement('input[placeholder="添加作品标题"]');
      const titleInput = document.querySelector('input[placeholder="添加作品标题"]') as HTMLInputElement;
      if (!titleInput) throw new Error("未找到抖音标题输入框。");
      console.info("[MultiPost:step]", "填写标题和正文…");
      const titleSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      if (!titleSetter) throw new Error("无法设置抖音标题输入框。");
      titleSetter.call(titleInput, title || "");
      titleInput.dispatchEvent(new Event("input", { bubbles: true }));
      titleInput.dispatchEvent(new Event("change", { bubbles: true }));

      const contentEditor = document.querySelector(
        'div.zone-container.editor-kit-container.editor.editor-comp-publish[contenteditable="true"]',
      ) as HTMLDivElement;
      if (!contentEditor) throw new Error("未找到抖音正文编辑器。");
      {
        contentEditor.focus();
        const pasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });

        pasteEvent.clipboardData.setData("text/plain", content || "");
        contentEditor.dispatchEvent(pasteEvent);

        // 抖音话题限制 4 个,以 #tag 方式追加到末尾
        if (tags?.length) {
          for (const tag of tags.slice(0, 4)) {
            contentEditor.focus();
            const tagPaste = new ClipboardEvent("paste", {
              bubbles: true,
              cancelable: true,
              clipboardData: new DataTransfer(),
            });
            tagPaste.clipboardData?.setData("text/plain", ` #${tag}`);
            contentEditor.dispatchEvent(tagPaste);
            await new Promise((resolve) => setTimeout(resolve, 600));
          }
          contentEditor.dispatchEvent(
            new KeyboardEvent("keydown", {
              bubbles: true,
              cancelable: true,
              key: "Escape",
              code: "Escape",
              keyCode: 27,
              which: 27,
            }),
          );
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
      }

      console.info("[MultiPost:step]", "检查填充结果…");

      if (data.isAutoPublish) {
        await new Promise((resolve) => setTimeout(resolve, 5000));
        const buttons = document.querySelectorAll("button");
        const publishButton = Array.from(buttons).find((e) => e.textContent?.trim() === "发布");
        if (publishButton) {
          console.debug("sendButton clicked");
          (publishButton as HTMLButtonElement).click();
          await new Promise((resolve) => setTimeout(resolve, 10000));
          window.location.href = "https://creator.douyin.com/creator-micro/content/manage";
        } else {
          console.debug("未找到'发布'按钮");
        }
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
