import type { ArticleData, InjectorOutcome, SyncData } from "~sync/common";

export async function ArticleSSPai(data: SyncData): Promise<InjectorOutcome> {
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
      console.debug("ArticleSSPai", data);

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

      async function findElementByText(
        selector: string,
        text: string,
        maxRetries = 5,
        retryInterval = 1000,
      ): Promise<Element | null> {
        for (let i = 0; i < maxRetries; i++) {
          const elements = document.querySelectorAll(selector);
          const element = Array.from(elements).find((element) => element.textContent?.includes(text));

          if (element) {
            return element;
          }

          console.log(`未找到包含文本 "${text}" 的元素，尝试次数：${i + 1}`);
          await new Promise((resolve) => setTimeout(resolve, retryInterval));
        }

        console.error(`在 ${maxRetries} 次尝试后未找到包含文本 "${text}" 的元素`);
        return null;
      }

      const articleData = data.origin as ArticleData;

      // 上传封面图片
      async function uploadCoverImage() {
        // 检查是否有封面图片
        if (!articleData.cover) {
          console.debug("没有封面图片需要上传");
          return true;
        }

        try {
          const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement;
          if (!fileInput) {
            console.debug("未找到文件上传输入框");
            return false;
          }

          const dataTransfer = new DataTransfer();
          const coverImage = articleData.cover;

          console.debug("开始上传文件", coverImage);

          // 从blob URL获取文件内容并创建File对象
          const response = await fetch(coverImage.url);
          const arrayBuffer = await response.arrayBuffer();
          const file = new File([arrayBuffer], coverImage.name, { type: coverImage.type });

          // 添加文件到DataTransfer对象
          dataTransfer.items.add(file);
          console.debug("文件已准备");

          if (dataTransfer.files.length > 0) {
            // 设置文件输入框的files属性并触发change事件
            fileInput.files = dataTransfer.files;
            const changeEvent = new Event("change", { bubbles: true });
            fileInput.dispatchEvent(changeEvent);
            console.debug("文件上传操作完成");
          }

          await new Promise((resolve) => setTimeout(resolve, 5000));

          const cutAndUseButtonSpan = await findElementByText("span", "裁切并使用");
          if (cutAndUseButtonSpan) {
            const cutAndUseButton = cutAndUseButtonSpan.parentElement;
            if (cutAndUseButton) {
              const clickEvent = new Event("click", { bubbles: true });
              cutAndUseButton.dispatchEvent(clickEvent);
            }
          }

          return true;
        } catch (error) {
          console.error("上传封面图片失败:", error);
          return false;
        }
      }

      // 填充文章内容
      async function fillArticleContent() {
        // 等待标题输入框出现
        const titleTextarea = (await waitForElement('textarea[placeholder="请输入标题..."]')) as HTMLTextAreaElement;
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 设置标题
        titleTextarea.value = articleData.title?.slice(0, 100) || "";
        titleTextarea.dispatchEvent(new Event("input", { bubbles: true }));
        titleTextarea.dispatchEvent(new Event("change", { bubbles: true }));
        console.debug("titleTextarea", titleTextarea, titleTextarea.value);

        // 等待编辑器加载
        const editorDiv = (await waitForElement('div[contenteditable="true"]')) as HTMLDivElement;
        if (!editorDiv) {
          console.debug("未找到编辑器元素");
          return false;
        }

        const editor = (editorDiv.querySelector("p") as HTMLElement | null) ?? editorDiv;

        // 填充内容
        editor.focus();
        const pasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        pasteEvent.clipboardData.setData("text/plain", articleData.markdownContent || "");
        editor.dispatchEvent(pasteEvent);
        editor.dispatchEvent(new Event("input", { bubbles: true }));
        editor.dispatchEvent(new Event("change", { bubbles: true }));

        await new Promise((resolve) => setTimeout(resolve, 3000));

        const convertButtonSpan = await findElementByText("span", "立即转换");
        if (convertButtonSpan) {
          const convertButton = convertButtonSpan.parentElement;
          if (convertButton) {
            const clickEvent = new Event("click", { bubbles: true });
            convertButton.dispatchEvent(clickEvent);
          }
        }
        return true;
      }

      // 发布文章
      async function publishArticle(): Promise<void> {
        const __mpRun = async () => {
          if (data.isAutoPublish) {
            const publishButton = await findElementByText("button", "发布");
            if (publishButton) {
              const clickEvent = new Event("click", { bubbles: true });
              publishButton.dispatchEvent(clickEvent);
            }
            return;
          }

          const previewButton =
            document.querySelector("a.editor-extra-button-preview") || (await findElementByText("button", "预览"));
          console.debug("previewButton", previewButton);

          if (previewButton) {
            console.debug("previewButton clicked");
            const clickEvent = new Event("click", { bubbles: true });
            previewButton.dispatchEvent(clickEvent);
          } else {
            console.debug('未找到"预览"按钮');
          }
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("submit", __mpRun, "unknown");
        return __mpRun();
      }

      // 主流程
      try {
        // 等待页面编辑器就绪后再上传封面，避免提前查询不到封面 input
        await waitForElement('textarea[placeholder="请输入标题..."]');
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 上传封面图片
        await uploadCoverImage();

        const contentFilled = await fillArticleContent();
        if (!contentFilled) {
          throw new Error("填充文章内容失败");
        }

        await publishArticle();
      } catch (error) {
        console.error("发布文章失败:", error);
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
