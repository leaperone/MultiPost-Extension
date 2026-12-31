/**
 * 搜狐号文章发布(experimental,待线上验证)
 *
 * Sohu ARTICLE DOM fallback 路径实现。选择器与流程需线上回归验证。
 */
import type { ArticleData, InjectorOutcome, SyncData } from "~sync/common";

export async function ArticleSohu(data: SyncData): Promise<InjectorOutcome> {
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

      function sleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
      }

      function waitForElement(selector: string, timeout = 15000): Promise<Element> {
        return new Promise((resolve, reject) => {
          const element = document.querySelector(selector);
          if (element) {
            resolve(element);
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
            reject(new Error(`Element with selector "${selector}" not found within ${timeout}ms`));
          }, timeout);
        });
      }

      function setControlValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
        const prototype =
          element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const valueSetter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
        if (valueSetter) {
          valueSetter.call(element, value);
        } else {
          element.value = value;
        }
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }

      function clickPublishButton(): void {
        const refCandidates = Array.from(document.querySelectorAll("li.positive-button")) as HTMLElement[];
        const fallbackCandidates = Array.from(document.querySelectorAll("button, [role='button']")) as HTMLElement[];
        const publishButton =
          refCandidates.find((element) => element.textContent?.trim().includes("发布")) ??
          fallbackCandidates.find((element) => element.textContent?.trim().includes("发布"));
        if (publishButton) {
          publishButton.dispatchEvent(new Event("click", { bubbles: true }));
        } else {
          console.debug("搜狐号:未找到发布按钮");
        }
      }

      async function uploadCover(): Promise<boolean> {
        const __mpRun = async () => {
          if (!articleData.cover?.url) return true;

          const uploadTrigger = (document.querySelector('span[class="upload-tip"]') ??
            document.querySelector("span.upload-tip")) as HTMLElement | null;
          if (!uploadTrigger) {
            console.debug("搜狐号:未找到封面上传入口");
            return false;
          }
          uploadTrigger.click();
          await sleep(1000);

          const localUploadTab = Array.from(document.querySelectorAll<HTMLElement>("h3")).find((element) =>
            element.textContent?.includes("本地上传"),
          );
          localUploadTab?.click();
          if (localUploadTab) await sleep(1000);

          const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
          if (!fileInput) {
            console.debug("搜狐号:未找到封面文件输入框");
            return false;
          }

          const response = await fetch(articleData.cover.url);
          if (!response.ok) throw new Error(`搜狐号:获取封面失败 HTTP ${response.status}`);
          const arrayBuffer = await response.arrayBuffer();
          const file = new File([arrayBuffer], articleData.cover.name, { type: articleData.cover.type });
          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(file);
          fileInput.files = dataTransfer.files;
          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));
          await sleep(5000);

          const confirmButton = Array.from(document.querySelectorAll<HTMLElement>("p.button.positive-button")).find(
            (element) => element.textContent?.includes("确定"),
          );
          if (!confirmButton) {
            console.debug("搜狐号:未找到封面确认按钮");
            return false;
          }
          confirmButton.dispatchEvent(new Event("click", { bubbles: true }));
          await sleep(2000);
          return true;
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
        return __mpRun();
      }

      try {
        await waitForElement('div[contenteditable="true"], div.ql-editor');
        await sleep(2000);

        const titleInput = (document.querySelector('input[placeholder="请输入标题（5-72字）"]') ??
          document.querySelector('input[placeholder*="标题"], textarea[placeholder*="标题"]')) as
          | HTMLInputElement
          | HTMLTextAreaElement
          | null;
        if (titleInput) {
          setControlValue(titleInput, articleData.title?.slice(0, 72) || "");
        } else {
          console.debug("搜狐号:未找到标题输入框");
        }

        const editor = (document.querySelector('div.ql-editor[contenteditable="true"]') ??
          document.querySelector('div.ql-editor, div[contenteditable="true"]')) as HTMLElement | null;
        if (!editor) {
          console.debug("搜狐号:未找到 Quill 编辑器元素");
          return __mpFinish(true);
        }

        const htmlContent = articleData.htmlContent || "";
        editor.focus();
        editor.innerHTML = htmlContent;
        editor.dispatchEvent(new Event("input", { bubbles: true }));
        editor.dispatchEvent(new Event("change", { bubbles: true }));
        if (htmlContent.trim() && !editor.textContent?.trim() && !editor.querySelector("img")) {
          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          pasteEvent.clipboardData?.setData("text/html", htmlContent);
          editor.dispatchEvent(pasteEvent);
          editor.dispatchEvent(new Event("input", { bubbles: true }));
          editor.dispatchEvent(new Event("change", { bubbles: true }));
        }
        await sleep(5000);

        const coverUploaded = await uploadCover();

        if (data.isAutoPublish === true) {
          if (!coverUploaded) {
            console.error("搜狐号:封面未完成，跳过自动发布");
            return __mpFinish(true);
          }
          clickPublishButton();
        }
      } catch (error) {
        console.error("搜狐号文章发布出错:", error);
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
