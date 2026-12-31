import type { DynamicData, InjectorOutcome, SyncData } from "../common";

export async function DynamicReddit(data: SyncData): Promise<InjectorOutcome> {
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
      console.log("Reddit 函数被调用");

      function waitForElement(selector: string, timeout = 15000): Promise<Element> {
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
        titleHost: 'post-composer-title[name="title"]',
        legacySection: 'faceplate-form-section[name="type"][pattern="TEXT|VIDEO|IMAGE|GALLERY|LINK|CROSSPOST|AMA"]',
        body: 'shreddit-composer[name="body"] div[contenteditable="true"]',
        submitButton: "r-post-form-submit-button#submit-post-button",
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

      function findTitleTextarea(): HTMLTextAreaElement | null {
        const titleHost =
          document.querySelector(SELECTORS.titleHost) ??
          document.querySelector(SELECTORS.legacySection)?.querySelector(SELECTORS.titleHost);
        return (
          (titleHost?.shadowRoot?.querySelector("textarea") as HTMLTextAreaElement | null) ??
          (document
            .querySelector("faceplate-textarea-input")
            ?.shadowRoot?.querySelector('textarea[id="innerTextArea"]') as HTMLTextAreaElement | null)
        );
      }

      function findBodyEditor(): HTMLDivElement | null {
        return (
          (document.querySelector(SELECTORS.body) as HTMLDivElement | null) ??
          (document.querySelector(SELECTORS.legacySection)?.querySelector(SELECTORS.body) as HTMLDivElement | null)
        );
      }

      function findToolbarMediaInput(mediaType: "image" | "video"): HTMLInputElement | null {
        const hosts = document.querySelectorAll(
          `post-composer-toolbar-button-${mediaType}, post-composer-standalone-toolbar`,
        );
        for (const host of Array.from(hosts)) {
          const input = host.shadowRoot?.querySelector<HTMLInputElement>(
            `input[type="file"][data-media-type="${mediaType}"]`,
          );
          if (input) return input;
        }
        return null;
      }

      async function uploadMediaViaToolbar(
        mediaFiles: Array<{ url: string; name: string; type?: string }>,
      ): Promise<boolean> {
        const videoFiles = mediaFiles.filter((file) => file.type?.startsWith("video/"));
        const targetFiles = videoFiles.length > 0 ? videoFiles.slice(0, 1) : mediaFiles;
        const mediaType: "image" | "video" = videoFiles.length > 0 ? "video" : "image";
        const fileInput = findToolbarMediaInput(mediaType);
        if (!fileInput) return false;

        const dataTransfer = new DataTransfer();
        for (const fileData of targetFiles) {
          try {
            const response = await fetch(fileData.url);
            const arrayBuffer = await response.arrayBuffer();
            dataTransfer.items.add(
              new File([arrayBuffer], fileData.name, { type: fileData.type || "application/octet-stream" }),
            );
          } catch (error) {
            console.error("获取文件失败:", error);
          }
        }
        if (dataTransfer.files.length === 0) return false;

        fileInput.files = dataTransfer.files;
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
        fileInput.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      }

      try {
        const { title, content, images, videos, tags } = data.data as DynamicData;

        // Reddit has shipped both the older shadow-DOM composer and the newer
        // faceplate form. Keep both paths so a staged rollout does not break fill.
        await waitForElement("faceplate-form-section, faceplate-textarea-input, post-composer-title").catch(() => null);

        const modernEditor = findBodyEditor();

        // 如果有媒体文件且处于旧版 composer，先切换到 Image & Video 标签
        const mediaFiles = [...(images || []), ...(videos || [])];
        if (mediaFiles.length > 0 && !modernEditor) {
          const tablist = document
            .querySelector("r-post-type-select")
            ?.shadowRoot?.querySelector("div[role='tablist']")
            ?.querySelectorAll("faceplate-tracker");
          console.debug("tablist", tablist);
          if (tablist && tablist.length > 1) {
            const tabButton = tablist[1].querySelector("button");
            if (tabButton) {
              tabButton.click();
              await sleep(1000);
            }
          }
        }

        // 填写标题
        const titleTextarea = findTitleTextarea();
        console.debug("titleTextarea", titleTextarea);
        if (!titleTextarea) {
          console.debug("未找到标题元素");
          return __mpFinish(true);
        }
        setNativeInputValue(titleTextarea, title?.slice(0, 300) || "");

        // 先填写正文，再通过新版工具栏文件输入上传媒体（避免粘贴媒体破坏正文焦点）
        const editors = document.querySelectorAll('div[contenteditable="true"]');
        console.debug("qlEditors", editors);
        const editor = modernEditor || (editors[2] as HTMLDivElement | undefined);
        if (editor) {
          console.debug("qlEditor -->", editor);
          editor.focus();
          await sleep(1000);

          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}`).join(" ")}` : "";
          pasteEvent.clipboardData?.setData("text/plain", `${content || ""}${tagSuffix}`);
          editor.dispatchEvent(pasteEvent);
          editor.dispatchEvent(new Event("input", { bubbles: true }));
          editor.dispatchEvent(new Event("change", { bubbles: true }));
        }

        // 上传媒体文件：优先使用新版 shadowRoot 工具栏文件输入，其次回退到旧版上传路径
        if (mediaFiles.length > 0) {
          const uploadedViaToolbar = await uploadMediaViaToolbar(mediaFiles);
          if (uploadedViaToolbar) {
            console.debug("通过新版工具栏完成媒体上传");
            await sleep(2000);
          } else if (modernEditor) {
            modernEditor.focus();
            const mediaPasteEvent = new ClipboardEvent("paste", {
              bubbles: true,
              cancelable: true,
              clipboardData: new DataTransfer(),
            });

            for (const fileData of mediaFiles) {
              console.debug("try upload file", fileData);
              try {
                const response = await fetch(fileData.url);
                const arrayBuffer = await response.arrayBuffer();
                const file = new File([arrayBuffer], fileData.name, { type: fileData.type });
                mediaPasteEvent.clipboardData?.items.add(file);
              } catch (error) {
                console.error("获取文件失败:", error);
              }
            }

            modernEditor.dispatchEvent(mediaPasteEvent);
            await sleep(1000);
          } else {
            const fileInput = document
              .querySelector("r-post-media-input")
              ?.shadowRoot?.querySelector("input") as HTMLInputElement | null;
            console.debug("input", fileInput);

            if (fileInput) {
              const dataTransfer = new DataTransfer();
              for (const fileData of mediaFiles) {
                console.debug("try upload file", fileData);
                try {
                  const response = await fetch(fileData.url);
                  const arrayBuffer = await response.arrayBuffer();
                  const file = new File([arrayBuffer], fileData.name, { type: fileData.type });
                  dataTransfer.items.add(file);
                } catch (error) {
                  console.error("获取文件失败:", error);
                }
              }

              fileInput.files = dataTransfer.files;
              fileInput.dispatchEvent(new Event("change", { bubbles: true }));
              fileInput.dispatchEvent(new Event("input", { bubbles: true }));
              console.debug("文件上传操作完成");
            }
          }
        }

        // 自动提交
        if (data.isAutoPublish) {
          await sleep(5000);

          const submitButton = document.querySelector(SELECTORS.submitButton);
          console.debug("submitButton", submitButton);
          if (submitButton) {
            const innerButton = submitButton.shadowRoot?.querySelector("button");
            if (innerButton) {
              console.debug("自动发布：点击提交按钮");
              innerButton.click();
            }
          }
        } else {
          console.debug("帖子准备就绪，等待手动发布");
        }
      } catch (error) {
        console.error("Reddit 发布过程中出错:", error);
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
