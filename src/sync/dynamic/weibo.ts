import type { DynamicData, InjectorOutcome, SyncData } from "../common";

export async function DynamicWeibo(data: SyncData): Promise<InjectorOutcome> {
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
      const { content, images, title } = data.data as DynamicData;
      const report = (step: string, outcome: string, reasonCode?: string): void => {
        try {
          const mark = (globalThis as { __mpMark?: (step: string, outcome: string, reasonCode?: string) => void })
            .__mpMark;
          if (typeof mark === "function") mark(step, outcome, reasonCode);
        } catch {
          /* Telemetry must not break publishing. */
        }
      };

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

      // 辅助函数：等待多个元素出现
      function waitForElements(selector: string, count: number, timeout = 30000): Promise<Element[]> {
        return new Promise((resolve, reject) => {
          const checkElements = () => {
            const elements = document.querySelectorAll(selector);
            if (elements.length >= count) {
              resolve(Array.from(elements));
              return;
            }

            if (Date.now() - startTime > timeout) {
              report("media_upload", "failed", "element_not_found");
              reject(new Error(`未能在 ${timeout}ms 内找到 ${count} 个 "${selector}" 元素`));
              return;
            }

            setTimeout(checkElements, 100);
          };

          const startTime = Date.now();
          checkElements();
        });
      }

      // 辅助函数：等待所有图片上传完成
      function waitForUploadsToComplete(timeout = 60000): Promise<void> {
        return new Promise((resolve, reject) => {
          const startTime = Date.now();

          const checkStatus = () => {
            // 查找所有表示正在加载的元素
            const loadingElements = document.querySelectorAll(".Image_loading_1lfUB");

            // 如果没有正在加载的元素，说明上传完成
            if (loadingElements.length === 0) {
              console.log("所有图片上传已完成。");
              resolve();
              return;
            }

            // 检查是否超时
            if (Date.now() - startTime > timeout) {
              report("media_upload", "timed_out", "wait_timeout");
              reject(new Error(`图片上传在 ${timeout}ms 内未完成。`));
              return;
            }

            // 稍后重试
            setTimeout(checkStatus, 500);
          };

          // `waitForElements` 返回后，加载动画可能还未渲染出来，延迟一下首次检查
          setTimeout(checkStatus, 100);
        });
      }

      // 辅助函数：上传文件
      async function uploadFiles() {
        const fileInput = (await waitForElement('input[type="file"]')) as HTMLInputElement;
        if (!fileInput) {
          console.error("未找到文件输入元素");
          return;
        }

        const dataTransfer = new DataTransfer();

        for (const file of images) {
          const response = await fetch(file.url);
          const blob = await response.blob();
          const imageFile = new File([blob], file.name, { type: file.type });
          console.log(`文件: ${imageFile.name} ${imageFile.type} ${imageFile.size}`);
          dataTransfer.items.add(imageFile);
        }

        if (dataTransfer.files.length > 0) {
          fileInput.files = dataTransfer.files;
          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));
          await new Promise((resolve) => setTimeout(resolve, 2000)); // 等待文件处理
          console.log("文件上传操作完成");
        } else {
          console.error("没有成功添加任何文件");
        }
      }

      try {
        // 使用 findElementByText 函数查找输入元素
        const inputElement = (await waitForElement(
          'textarea[placeholder="有什么新鲜事想分享给大家？"]',
        )) as HTMLTextAreaElement;

        if (!inputElement) {
          throw new Error("未找到微博输入框");
        }

        // 组合标题、正文、tags(#tag# 是微博话题写法)
        const { tags } = data.data as DynamicData;
        const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}#`).join(" ")}` : "";
        const fullContent = `${title}\n${content}${tagSuffix}`;

        // 填写内容
        inputElement.value = fullContent;
        inputElement.dispatchEvent(new Event("input", { bubbles: true }));

        console.log("成功填入微博内容");

        // 处理图片上传
        if (images && images.length > 0) {
          await uploadFiles();
          await waitForElements('i[title="删除"]', images.length);
          await waitForUploadsToComplete();
        }

        console.log("成功填入微博内容和图片");

        // 处理自动发布
        if (data.isAutoPublish) {
          const sendButtons = document.querySelectorAll("span.woo-button-content");
          const sendButton = Array.from(sendButtons).find((button) => button.textContent?.includes("发送"));

          if (sendButton) {
            console.log("点击发送按钮");
            await new Promise((resolve) => setTimeout(resolve, 10000));
            let submitted = false;
            for (let attempt = 0; attempt < 20; attempt++) {
              (sendButton as HTMLElement).click();
              await new Promise((resolve) => setTimeout(resolve, 800));
              const uploadingNotice = Array.from(document.querySelectorAll("div")).find(
                (element) => element.textContent === "素材正在上传中，请稍后",
              );
              if (!uploadingNotice) {
                submitted = true;
                break;
              }
              await new Promise((resolve) => setTimeout(resolve, 3000));
            }
            if (!submitted) throw new Error("微博素材上传未完成，已停止自动发布");
            await new Promise((resolve) => setTimeout(resolve, 3000));
            window.location.reload();
          } else {
            console.log("未找到'发送'按钮");
          }
        }
      } catch (error) {
        console.error("填入微博内容或上传图片时出错:", error);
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
