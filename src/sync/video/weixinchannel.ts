/**
 * @file 微信视频号发布同步功能
 * @description 处理视频同步发布到微信视频号，支持wujie微前端框架的shadow DOM环境
 * @author Chrome Extension Team
 * @date 2024-01-01
 */

import type { FileData, InjectorOutcome, SyncData, VideoData } from "../common";

/**
 * 微信视频号视频发布处理函数
 * @description 自动化填写视频标题、描述、标签，上传视频文件，处理原创声明和发布操作
 * @param data - 同步数据，包含视频信息和发布配置
 * @throws {Error} 当查找关键元素失败或发布过程出错时抛出错误
 */
export async function VideoWeiXinChannel(data: SyncData): Promise<InjectorOutcome> {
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
      /**
       * Format date to yyyy-MM-dd HH:mm format
       * @param date - Date object to format
       * @returns Formatted date string
       */
      function formatDate(date: Date): string {
        const year = date.getFullYear();
        const month = String(date.getMonth() + 1).padStart(2, "0");
        const day = String(date.getDate()).padStart(2, "0");
        const hours = String(date.getHours()).padStart(2, "0");
        const minutes = String(date.getMinutes()).padStart(2, "0");
        return `${year}-${month}-${day} ${hours}:${minutes}`;
      }

      /**
       * 解析视频号所在的根节点（视频号运行在 wujie 微前端的 shadow DOM 内）
       * @returns wujie-app 的 shadowRoot；若不存在则回退到 document
       */
      function getRoot(): Document | ShadowRoot {
        const wujieApp = document.querySelector("wujie-app");
        return wujieApp?.shadowRoot || document;
      }

      async function waitForWujieApp(timeout = 30000): Promise<Document | ShadowRoot> {
        const overrideMs = (globalThis as { __mpWeixinWaitTimeoutMs?: number }).__mpWeixinWaitTimeoutMs;
        const effectiveTimeout =
          typeof overrideMs === "number" && Number.isFinite(overrideMs) && overrideMs > 0
            ? Math.min(timeout, overrideMs)
            : timeout;
        const deadline = Date.now() + effectiveTimeout;
        while (Date.now() < deadline) {
          const wujieApp = document.querySelector("wujie-app");
          if (wujieApp?.shadowRoot) {
            return wujieApp.shadowRoot;
          }
          if (!wujieApp && document.querySelector('input[type="file"]')) {
            return document;
          }
          await new Promise((resolve) => setTimeout(resolve, Math.max(1, Math.min(200, effectiveTimeout))));
        }
        return getRoot();
      }

      const report = (step: string, outcome: string, reasonCode?: string): void => {
        try {
          const mark = (globalThis as { __mpMark?: (step: string, outcome: string, reasonCode?: string) => void })
            .__mpMark;
          if (typeof mark === "function") mark(step, outcome, reasonCode);
        } catch {
          /* Telemetry must not break publishing. */
        }
      };

      /**
       * 等待元素出现，支持Shadow DOM查询
       * @param selector - CSS选择器
       * @param timeout - 超时时间（毫秒）
       * @returns Promise<Element> 找到的元素
       */
      function waitForElement(selector: string, timeout = 30000, optional = false): Promise<Element> {
        const overrideMs = (globalThis as { __mpWeixinWaitTimeoutMs?: number }).__mpWeixinWaitTimeoutMs;
        const effectiveTimeout =
          typeof overrideMs === "number" && Number.isFinite(overrideMs) && overrideMs > 0
            ? Math.min(timeout, overrideMs)
            : timeout;
        return new Promise((resolve, reject) => {
          /**
           * 在指定根节点下查找元素，支持Shadow DOM
           * @param root - 根节点
           * @returns Element | null 找到的元素或null
           */
          function findElementInRoot(root: Document | DocumentFragment | ShadowRoot): Element | null {
            // 先在当前根节点下查找
            const element = root.querySelector(selector);
            if (element) return element;

            // 查找所有可能包含shadow-root的元素
            const allElements = root.querySelectorAll("*");
            for (const el of allElements) {
              if (el.shadowRoot) {
                const found = findElementInRoot(el.shadowRoot);
                if (found) return found;
              }
            }

            return null;
          }

          /**
           * 查找wujie-app的shadow-root并在其中搜索元素
           * @returns Element | null 找到的元素或null
           */
          function findInWujieApp(): Element | null {
            // 查找wujie-app元素
            const wujieApp = document.querySelector("wujie-app");

            if (wujieApp?.shadowRoot) {
              const element = wujieApp.shadowRoot.querySelector(selector);

              if (element) {
                return element;
              }

              // 如果直接查找失败，尝试递归查找
              return findElementInRoot(wujieApp.shadowRoot);
            }

            // 如果没有找到wujie-app，尝试在整个文档中查找
            return findElementInRoot(document);
          }

          let settled = false;
          let timeoutTimer: ReturnType<typeof setTimeout> | undefined;
          let shadowTimer: ReturnType<typeof setTimeout> | undefined;
          let intervalCheck: ReturnType<typeof setInterval> | undefined;
          let shadowObserver: MutationObserver | undefined;

          // 首次查找
          const element = findInWujieApp();
          if (element) {
            settled = true;
            resolve(element);
            return;
          }

          const cleanup = () => {
            if (timeoutTimer !== undefined) clearTimeout(timeoutTimer);
            if (shadowTimer !== undefined) clearTimeout(shadowTimer);
            if (intervalCheck !== undefined) clearInterval(intervalCheck);
            observer.disconnect();
            shadowObserver?.disconnect();
          };

          const finish = (found: Element) => {
            if (settled) return;
            settled = true;
            cleanup();
            resolve(found);
          };

          // 设置MutationObserver监听DOM变化
          const observer = new MutationObserver(() => {
            const element = findInWujieApp();
            if (element) {
              finish(element);
            }
          });

          // 观察整个document的变化
          observer.observe(document.body, {
            childList: true,
            subtree: true,
          });

          // 特别处理wujie-app的shadow-root
          const checkWujieApp = () => {
            const wujieApp = document.querySelector("wujie-app");
            if (wujieApp?.shadowRoot) {
              shadowObserver = new MutationObserver(() => {
                const element = wujieApp.shadowRoot!.querySelector(selector);
                if (element) {
                  finish(element);
                }
              });

              shadowObserver.observe(wujieApp.shadowRoot, {
                childList: true,
                subtree: true,
              });

              // 超时时也要断开shadow observer
              shadowTimer = setTimeout(() => {
                shadowObserver?.disconnect();
              }, timeout);
            }
          };

          // 立即检查一次
          checkWujieApp();

          // 定期重新检查wujie-app（防止wujie-app后加载）
          intervalCheck = setInterval(() => {
            const element = findInWujieApp();
            if (element) {
              finish(element);
            }
          }, 300);

          // 设置超时
          timeoutTimer = setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            if (!optional) {
              const step = selector.includes("file")
                ? "media_upload"
                : /input|textarea|editor|contenteditable/i.test(selector)
                  ? "text_fill"
                  : "page_open";
              report(step, "failed", "element_not_found");
            }
            reject(new Error(`Element with selector "${selector}" not found within ${effectiveTimeout}ms`));
          }, effectiveTimeout);
        });
      }

      /**
       * 等待元素出现但不抛错：超时返回 null，避免单个字段缺失中断整个发布流程
       * @param selector - CSS选择器
       * @param timeout - 超时时间（毫秒）
       */
      async function waitForElementOptional(selector: string, timeout = 8000): Promise<Element | null> {
        return waitForElement(selector, timeout, true).catch(() => null);
      }

      /**
       * 上传视频文件
       * @param file - 视频文件
       */
      async function uploadVideo(file: File): Promise<void> {
        const __mpRun = async () => {
          const fileInput = (await waitForElement('input[type="file"]')) as HTMLInputElement;

          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(file);
          fileInput.files = dataTransfer.files;

          // 触发文件选择变化事件
          const changeEvent = new Event("change", { bubbles: true });
          fileInput.dispatchEvent(changeEvent);
          const inputEvent = new Event("input", { bubbles: true });
          fileInput.dispatchEvent(inputEvent);

          console.log("视频上传事件已触发");
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("media_upload", __mpRun, "unknown");
        return __mpRun();
      }

      /**
       * 设置定时发布时间
       * @param scheduledPublishTime - 定时发布时间戳（毫秒）
       * @param root - 根节点（Document 或 ShadowRoot），用于查询元素
       */
      async function setScheduledPublishTime(
        scheduledPublishTime: number,
        root: Document | ShadowRoot = document,
      ): Promise<void> {
        try {
          const labels = root.querySelectorAll("label");
          console.debug("labels -->", labels);

          const scheduledLabel = Array.from(labels).find((label) => {
            console.debug("label -->", label.textContent);
            return label.textContent?.trim() === "定时";
          });

          console.debug("scheduledLabel -->", scheduledLabel);

          if (scheduledLabel) {
            (scheduledLabel as HTMLElement).click();
            await new Promise((resolve) => setTimeout(resolve, 500));
          }

          const publishTimeInput = root.querySelector('input[placeholder="请选择发表时间"]') as HTMLInputElement;

          console.debug("publishTimeInput -->", publishTimeInput);

          if (publishTimeInput) {
            // 阻止事件冒泡的处理函数
            const stopEvent = (e: Event) => {
              e.stopPropagation();
              e.stopImmediatePropagation();
            };

            // 需要阻止的事件类型
            const eventTypes = ["input", "change", "blur", "focus", "keydown", "keyup"];

            // 添加事件监听器以阻止事件
            eventTypes.forEach((eventType) => {
              publishTimeInput.addEventListener(eventType, stopEvent, { capture: true });
            });

            try {
              // 移除 readonly 属性
              publishTimeInput.removeAttribute("readonly");

              // 格式化时间
              const formattedTime = formatDate(new Date(scheduledPublishTime));

              // 设置时间值（多种方式确保生效）
              publishTimeInput.value = formattedTime;
              publishTimeInput.setAttribute("value", formattedTime);
              publishTimeInput.defaultValue = formattedTime;
              publishTimeInput.setAttribute("data-value", formattedTime);

              console.debug("设置时间值:", formattedTime, "当前值:", publishTimeInput.value);
            } finally {
              // 延迟移除事件监听器
              setTimeout(() => {
                eventTypes.forEach((eventType) => {
                  publishTimeInput.removeEventListener(eventType, stopEvent, { capture: true });
                });
              }, 200);

              await new Promise((resolve) => setTimeout(resolve, 1000));

              // 触发 change 和 input 事件
              publishTimeInput.dispatchEvent(new Event("change", { bubbles: true }));
              publishTimeInput.dispatchEvent(new Event("input", { bubbles: true }));
            }
          }
        } catch (error) {
          console.error("setScheduledPublishTime failed:", error);
        }
      }

      /**
       * 把图片文件塞进指定的 file input 并触发 change/input
       * @param fileInput - 目标 input[type=file]
       * @param cover - 封面图片信息
       * @returns 是否成功设置文件
       */
      async function setCoverFile(fileInput: HTMLInputElement, cover: FileData): Promise<boolean> {
        if (!cover.type?.includes("image/")) return false;
        const response = await fetch(cover.url);
        const arrayBuffer = await response.arrayBuffer();
        const imageFile = new File([arrayBuffer], cover.name, { type: cover.type });
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(imageFile);
        if (dataTransfer.files.length === 0) return false;
        fileInput.files = dataTransfer.files;
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
        fileInput.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      }

      /**
       * 上传竖封面（主封面）。：入口 div.cover-preview-wrap，等待竖封面蒙层消失后上传
       * @param cover - 封面图片信息
       * @param root - 根节点（Document 或 ShadowRoot）
       */
      async function uploadCover(cover: FileData, root: Document | ShadowRoot): Promise<void> {
        const __mpRun = async () => {
          try {
            console.debug("tryCover", cover);
            const coverUploadButton = root.querySelector("div.cover-preview-wrap > div") as HTMLElement | null;
            console.debug("coverUpload -->", coverUploadButton);
            if (!coverUploadButton) return;

            // 视频未处理完时封面区会有竖封面蒙层，等它消失再点
            for (let i = 0; i < 20; i++) {
              const mask = root.querySelector("div.vertical-mask-layer");
              if (!mask) break;
              console.debug("mask is found, wait 3s");
              await new Promise((resolve) => setTimeout(resolve, 3000));
            }

            coverUploadButton.click();
            await waitForElementOptional("div.cover-control-wrap");

            const fileInput = root.querySelector(
              "div.cover-control-wrap input[type='file']",
            ) as HTMLInputElement | null;
            if (!fileInput) {
              console.error("封面上传文件输入框未找到");
              return;
            }

            const ok = await setCoverFile(fileInput, cover);
            if (!ok) return;
            console.debug("竖封面上传操作触发");

            await new Promise((resolve) => setTimeout(resolve, 2000));

            const buttons = root.querySelectorAll("div.finder-dialog-footer button");
            const confirmButton = Array.from(buttons).find((b) => b.textContent === "确认") as
              | HTMLButtonElement
              | undefined;
            if (confirmButton) {
              confirmButton.click();
              await new Promise((resolve) => setTimeout(resolve, 1000));
            }
          } catch (error) {
            console.error("uploadCover failed:", error);
          }
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
        return __mpRun();
      }

      /**
       * 上传横封面。：入口 div.horizon-img-wrap div.edit-btn → 直接编辑按钮 → 上传
       * @param cover - 横封面图片信息
       * @param root - 根节点（Document 或 ShadowRoot）
       */
      async function uploadCoverHorizontal(cover: FileData, root: Document | ShadowRoot): Promise<void> {
        try {
          console.debug("tryCoverHorizon", cover);
          const editButton = root.querySelector("div.horizon-img-wrap div.edit-btn") as HTMLElement | null;
          console.debug("coverUpload -->", editButton);
          if (!editButton) return;

          editButton.click();
          await waitForElementOptional("div.btn-directly-edit");

          const directlyEditButton = root.querySelector("div.btn-directly-edit > button") as HTMLButtonElement | null;
          console.debug("editBtn -->", directlyEditButton);
          if (!directlyEditButton) return;

          directlyEditButton.click();
          await waitForElementOptional("div.cover-control-wrap");

          const fileInput = root.querySelector("div.cover-control-wrap input[type='file']") as HTMLInputElement | null;
          if (!fileInput) {
            console.error("横封面上传文件输入框未找到");
            return;
          }

          const ok = await setCoverFile(fileInput, cover);
          if (!ok) return;
          console.debug("横封面上传操作触发");

          await new Promise((resolve) => setTimeout(resolve, 2000));

          const buttons = root.querySelectorAll("div.finder-dialog-footer button");
          const confirmButton = Array.from(buttons).find((b) => b.textContent === "确认") as
            | HTMLButtonElement
            | undefined;
          if (confirmButton) {
            confirmButton.click();
          }
        } catch (error) {
          console.error("uploadCoverHorizontal failed:", error);
        }
      }

      try {
        const {
          content,
          video,
          title,
          tags = [],
          cover,
          horizontalCover,
          verticalCover,
          description,
          scheduledPublishTime,
        } = data.data as VideoData;

        // 等待 wujie-app（最多 30s）与文件输入框就绪，再解析根节点
        console.info("[MultiPost:step]", "等待页面就绪…");
        await waitForWujieApp(30000);
        await waitForElement('input[type="file"]', 30000);
        const root = getRoot();

        // 处理视频上传
        if (video) {
          console.info("[MultiPost:step]", "上传视频…");
          const response = await fetch(video.url);
          const blob = await response.blob();
          const videoFile = new File([blob], video.name, { type: video.type });
          console.log(`视频文件: ${videoFile.name} ${videoFile.type} ${videoFile.size}`);

          await uploadVideo(videoFile);
          console.log("视频上传已初始化");
        }

        // 等待视频上传完成、标题/描述表单渲染出来
        console.info("[MultiPost:step]", "等待视频处理…");
        await new Promise((resolve) => setTimeout(resolve, 5000));

        // 处理标题输入（找不到不报错，避免中断后续字段填充）
        console.info("[MultiPost:step]", "填写标题和正文…");
        const titleInput = (await waitForElementOptional(
          'input[placeholder="填写短标题有机会获得更多流量"], input[placeholder="概括视频主要内容，字数建议6-16个字符"]',
        )) as HTMLInputElement | null;
        if (titleInput) {
          titleInput.value = title || "";
          titleInput.dispatchEvent(new Event("input", { bubbles: true }));
          console.log("标题已填写:", title);
        } else {
          console.error("未找到视频号标题输入框");
        }

        // 处理内容和标签输入
        const descriptionInput = (await waitForElementOptional(
          'div[data-placeholder="添加描述"]',
        )) as HTMLDivElement | null;

        if (descriptionInput) {
          // 输入主要内容（content 优先，回退 description）
          descriptionInput.focus();
          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          pasteEvent.clipboardData.setData("text/plain", content || description || "");
          descriptionInput.dispatchEvent(pasteEvent);

          await new Promise((resolve) => setTimeout(resolve, 500));

          // 添加标签
          if (tags.length > 0) console.info("[MultiPost:step]", "添加标签…");
          for (const tag of tags) {
            console.log("添加标签:", tag);
            descriptionInput.focus();

            const tagPasteEvent = new ClipboardEvent("paste", {
              bubbles: true,
              cancelable: true,
              clipboardData: new DataTransfer(),
            });
            tagPasteEvent.clipboardData.setData("text/plain", ` #${tag}`);
            descriptionInput.dispatchEvent(tagPasteEvent);

            await new Promise((resolve) => setTimeout(resolve, 1000));

            const enterEvent = new KeyboardEvent("keydown", {
              bubbles: true,
              cancelable: true,
              key: "Enter",
              code: "Enter",
              keyCode: 13,
              which: 13,
            });
            descriptionInput.dispatchEvent(enterEvent);

            await new Promise((resolve) => setTimeout(resolve, 1000));
          }
        } else {
          console.error("未找到视频号描述输入框");
        }

        // 处理原创声明（：先勾选，再在声明弹窗内勾选并点「声明原创」）
        const originalInput = root.querySelector(
          'input[type="checkbox"][class="ant-checkbox-input"]',
        ) as HTMLInputElement | null;

        if (originalInput) {
          console.info("[MultiPost:step]", "设置原创声明…");
          originalInput.click();
          await new Promise((resolve) => setTimeout(resolve, 1000));

          const declareInput = root.querySelector(
            'div.declare-body-wrapper input[type="checkbox"][class="ant-checkbox-input"]',
          ) as HTMLInputElement | null;

          if (declareInput) {
            declareInput.click();
            await new Promise((resolve) => setTimeout(resolve, 1000));

            const buttons = root.querySelectorAll('button[type="button"]');
            for (const button of Array.from(buttons)) {
              if (button.textContent === "声明原创") {
                console.log("点击声明原创按钮");
                (button as HTMLElement).click();
                await new Promise((resolve) => setTimeout(resolve, 1000));
                break;
              }
            }
          }
        }

        // 处理定时发布
        if (scheduledPublishTime) {
          console.info("[MultiPost:step]", "设置定时发布…");
          await new Promise((resolve) => setTimeout(resolve, 2000));
          await setScheduledPublishTime(scheduledPublishTime, root);
        }

        // 处理封面：，竖封面 + 横封面分别上传
        const mainCover = cover || verticalCover;
        if (mainCover) {
          console.info("[MultiPost:step]", "上传封面…");
          await uploadCover(mainCover, root);
          await new Promise((resolve) => setTimeout(resolve, 2000));
        }
        if (horizontalCover) {
          console.info("[MultiPost:step]", "上传横封面…");
          await uploadCoverHorizontal(horizontalCover, root);
        }

        console.info("[MultiPost:step]", "检查填充结果…");

        if (data.isAutoPublish === true) {
          console.info("[MultiPost:step]", "点击发布…");
          await new Promise((resolve) => setTimeout(resolve, 5000));

          // 处理发布按钮 - 支持shadow DOM查询
          const buttons = root.querySelectorAll("button");
          const publishButton = Array.from(buttons).find((b) => b.textContent?.trim() === "发表") as HTMLButtonElement;

          console.debug("sendButton", publishButton);

          if (publishButton) {
            console.debug("sendButton clicked");
            publishButton.click();
          } else {
            console.error('未找到"发表"按钮');
          }
        }
      } catch (error) {
        console.error("WeiXinVideo 发布过程中出错:", error);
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
