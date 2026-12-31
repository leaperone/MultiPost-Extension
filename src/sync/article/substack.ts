import type { ArticleData, InjectorOutcome, SyncData } from "../common";

// Substack Article - 长文章发布
export async function ArticleSubstack(data: SyncData): Promise<InjectorOutcome> {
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
      const articleData = data.data as ArticleData;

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
        timeout = 8000,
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

      async function uploadCover(cover: NonNullable<ArticleData["cover"]>): Promise<void> {
        let fileInput = document.querySelector("input#cover-file") as HTMLInputElement | null;
        let usedSettingsDialog = false;

        if (!fileInput) {
          const settingsButton = await waitForCondition(
            () =>
              Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((btn) =>
                /^(Settings|设置)$/i.test((btn.textContent || "").trim()),
              ) ?? null,
            8000,
          );
          if (!settingsButton) {
            console.debug("未找到封面上传元素或 Settings 按钮");
            return;
          }
          settingsButton.click();
          usedSettingsDialog = true;

          const previewButton = await waitForCondition(() => {
            const label = Array.from(document.querySelectorAll("label")).find((el) =>
              /Social preview/i.test((el.textContent || "").trim()),
            );
            return (label?.parentElement?.querySelector("button") as HTMLButtonElement | null) ?? null;
          }, 8000);
          if (!previewButton) return;
          previewButton.click();

          fileInput = await waitForElement(
            'input[type="file"][aria-label="Upload file"][accept="image/*"], input[type="file"].sr-only[accept="image/*"]',
            8000,
          )
            .then((el) => el as HTMLInputElement)
            .catch(() => null);
        }

        if (!fileInput) {
          console.debug("未找到封面上传元素");
          return;
        }

        console.debug("正在上传封面图片:", cover.name);
        const response = await fetch(cover.url);
        const arrayBuffer = await response.arrayBuffer();
        const coverFile = new File([arrayBuffer], cover.name, { type: cover.type });

        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(coverFile);
        if (dataTransfer.files.length === 0) return;

        fileInput.files = dataTransfer.files;
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
        fileInput.dispatchEvent(new Event("input", { bubbles: true }));
        console.debug("封面图片上传操作完成");

        if (!usedSettingsDialog) {
          await sleep(3000);
          return;
        }

        await waitForCondition(() => {
          const dialog = Array.from(document.querySelectorAll('[role="dialog"], [class*="panel-"]')).find((el) =>
            /Edit social preview/i.test(el.textContent || ""),
          );
          return (
            Boolean(dialog) &&
            (Boolean(dialog?.querySelector('img[src*="substack"], img[src^="blob:"]')) ||
              /Remove|Replace/i.test(dialog?.textContent || ""))
          );
        }, 15000);
        await sleep(500);

        const saveButton = await waitForCondition(() => {
          const dialog = Array.from(document.querySelectorAll('[role="dialog"], [class*="panel-"]')).find((el) =>
            /Edit social preview/i.test(el.textContent || ""),
          );
          if (!dialog) return null;
          return (
            Array.from(dialog.querySelectorAll<HTMLButtonElement>("button")).find(
              (btn) => /^(Save|保存)$/i.test((btn.textContent || "").trim()) && !btn.disabled,
            ) ?? null
          );
        }, 8000);
        if (saveButton) {
          saveButton.click();
          await sleep(1000);
        }

        const doneButton = Array.from(document.querySelectorAll<HTMLButtonElement>("button")).find((btn) =>
          /^(Done|完成)$/i.test((btn.textContent || "").trim()),
        );
        if (doneButton) {
          doneButton.click();
          await sleep(500);
        }
      }

      try {
        // 等待标题输入框出现
        await waitForElement("textarea#post-title");
        await sleep(1000);

        // 填写标题
        const titleInput = document.querySelector("textarea#post-title") as HTMLTextAreaElement;
        if (titleInput) {
          titleInput.value = articleData.title || "";
          titleInput.dispatchEvent(new Event("input", { bubbles: true }));
          titleInput.dispatchEvent(new Event("change", { bubbles: true }));
          console.debug("已填入标题:", articleData.title);
        }

        // 等待编辑器加载
        const editor = (await waitForElement('div[contenteditable="true"]')) as HTMLDivElement;
        if (!editor) {
          console.debug("未找到编辑器元素");
          return __mpFinish(true);
        }

        // 聚焦编辑器并粘贴内容
        editor.focus();

        const pasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        pasteEvent.clipboardData.setData("text/html", articleData.htmlContent || "");
        editor.dispatchEvent(pasteEvent);
        editor.dispatchEvent(new Event("input", { bubbles: true }));
        editor.dispatchEvent(new Event("change", { bubbles: true }));
        console.debug("已填入文章内容");

        // 上传封面图片
        if (articleData.cover?.url) {
          try {
            await uploadCover(articleData.cover);
          } catch (error) {
            console.error("上传封面图片失败:", error);
          }
        }

        // 等待内容渲染
        await new Promise((resolve) => setTimeout(resolve, 2000));

        // 查找发布按钮
        const publishButton = document.querySelector(
          "div.button_publish.item.editor-btn.editor-main-btn",
        ) as HTMLDivElement;

        if (publishButton) {
          console.debug("找到发布按钮");
          if (data.isAutoPublish) {
            console.debug("自动发布已启用，点击发布按钮");
            publishButton.dispatchEvent(new Event("click", { bubbles: true }));
          }
        } else {
          console.debug('未找到"发布"按钮');
        }
      } catch (error) {
        console.error("Substack 文章发布过程中出错:", error);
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
