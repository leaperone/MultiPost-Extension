import type { DynamicData, InjectorOutcome, SyncData } from "../common";

/**
 * 快手图文动态发布函数
 * @description 发布图文内容到快手平台
 * @param {SyncData} data - 同步数据，包含标题、内容、图片等信息
 */
export async function DynamicKuaishou(data: SyncData): Promise<InjectorOutcome> {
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

      // 检查图片数量
      if (!images || images.length === 0) {
        alert("发布图文，请至少提供一张图片");
        return __mpFinish(true);
      }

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

      // 模拟拖拽事件的函数
      function simulateDragAndDrop(element: HTMLElement, dataTransfer: DataTransfer) {
        const dragEvents = [
          new DragEvent("dragenter", { bubbles: true }),
          new DragEvent("dragover", { bubbles: true }),
          new DragEvent("drop", { bubbles: true, dataTransfer: dataTransfer }),
        ];
        for (const event of dragEvents) {
          Object.defineProperty(event, "preventDefault", { value: () => {} });
        }
        for (const event of dragEvents) {
          element.dispatchEvent(event);
        }
      }

      // 等待文件输入元素
      await waitForElement('input[type="file"]');
      await new Promise((resolve) => setTimeout(resolve, 1000));

      // 查找并点击上传图片的tab
      const uploadTab = document.querySelector("div#rc-tabs-0-tab-2") as HTMLElement;
      if (!uploadTab) {
        console.error("未找到 uploadTab");
        return __mpFinish(true);
      }
      uploadTab.click();
      await new Promise((resolve) => setTimeout(resolve, 2000));

      // 创建 DataTransfer 对象并添加文件
      const dataTransfer = new DataTransfer();
      for (const fileInfo of images) {
        console.log("try upload file", fileInfo);
        try {
          const response = await fetch(fileInfo.url);
          const arrayBuffer = await response.arrayBuffer();
          const file = new File([arrayBuffer], fileInfo.name, { type: fileInfo.type });
          dataTransfer.items.add(file);
        } catch (error) {
          console.error(`上传图片 ${fileInfo.url} 失败:`, error);
        }
      }

      // 查找上传图片按钮
      const buttons = document.querySelectorAll("button");
      const uploadButton = Array.from(buttons).find(
        (button) => button.textContent?.trim() === "上传图片",
      ) as HTMLElement;

      if (!uploadButton) {
        console.error("未找到'上传图片'按钮");
        return __mpFinish(true);
      }

      // 执行拖拽上传
      const dropTarget = uploadButton.parentElement?.parentElement as HTMLElement;
      simulateDragAndDrop(dropTarget, dataTransfer);
      console.log("文件上传操作完成");

      // 等待描述输入框出现
      await waitForElement('div[placeholder="添加合适的话题和描述，作品能获得更多推荐～"][contenteditable="true"]');

      // 查找描述输入框并粘贴内容
      const descriptionInput = document.querySelector(
        'div[placeholder="添加合适的话题和描述，作品能获得更多推荐～"][contenteditable="true"]',
      ) as HTMLDivElement;

      if (descriptionInput) {
        descriptionInput.focus();

        // 拼接标题、内容、tags(快手话题 #tag,限 4 个)
        const tagSuffix = tags?.length
          ? ` ${tags
              .slice(0, 4)
              .map((t) => `#${t}`)
              .join(" ")}`
          : "";
        const textContent = `${title ? `${title}\n` : ""}${content || ""}${tagSuffix}`;

        // 使用 ClipboardEvent 粘贴内容
        const pasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        pasteEvent.clipboardData?.setData("text/plain", textContent);
        descriptionInput.dispatchEvent(pasteEvent);
      }

      await new Promise((resolve) => setTimeout(resolve, 3000));

      // 如果是自动发布，提示需要手动确认
      if (data.isAutoPublish) {
        alert("为确保内容符合预期，请手动确认发布");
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
