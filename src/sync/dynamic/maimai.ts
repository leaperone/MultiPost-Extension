import type { DynamicData, InjectorOutcome, SyncData } from "../common";

export async function DynamicMaimai(data: SyncData): Promise<InjectorOutcome> {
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
      console.log("Maimai 函数被调用");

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

      try {
        const { title, content, images, videos, tags } = data.data as DynamicData;

        // 等待页面加载
        await waitForElement("div[contenteditable]");
        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 填写标题（可选）
        const titleInput = document.querySelector(
          "input[placeholder='输入标题会更受欢迎（选填）']",
        ) as HTMLInputElement;
        console.debug("titleInput", titleInput);
        if (titleInput && title) {
          titleInput.value = title;
          titleInput.dispatchEvent(new Event("input", { bubbles: true }));
          titleInput.dispatchEvent(new Event("change", { bubbles: true }));
        }

        // 填写内容
        const editor = document.querySelector("div[contenteditable]") as HTMLDivElement;
        console.debug("qlEditor", editor);
        if (!editor) {
          console.debug("未找到编辑器元素");
          return __mpFinish(true);
        }

        const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}`).join(" ")}` : "";
        const htmlContent = `${(content || "").replace(/\n/g, "<br>")}${tagSuffix}`;
        editor.innerHTML = htmlContent;
        editor.dispatchEvent(new Event("input", { bubbles: true }));
        editor.dispatchEvent(new Event("change", { bubbles: true }));

        // 上传媒体文件
        const mediaFiles = [...(images || []), ...(videos || [])];
        if (mediaFiles.length > 0) {
          // 检查是否有视频，如果有视频只上传第一个视频
          const hasVideo = mediaFiles.some((file) => file.type.startsWith("video/"));
          let filesToUpload = mediaFiles;
          if (hasVideo) {
            const videoFile = mediaFiles.find((file) => file.type.startsWith("video/"));
            if (videoFile) {
              filesToUpload = [videoFile];
            }
          }

          // 根据类型选择不同的 input
          const fileInput = document.querySelector(
            hasVideo ? 'input[type="file"][id="video"]' : 'input[type="file"][id="picture"]',
          ) as HTMLInputElement;

          if (!fileInput) {
            console.debug("未找到文件输入元素");
            return __mpFinish(true);
          }

          const dataTransfer = new DataTransfer();
          for (let i = 0; i < filesToUpload.length; i++) {
            if (i >= 9) {
              console.debug("最多上传9张图片");
              break;
            }
            const fileData = filesToUpload[i];
            console.debug("try upload file", fileData);
            try {
              const response = await fetch(fileData.url);
              const arrayBuffer = await response.arrayBuffer();
              const file = new File([arrayBuffer], fileData.name, { type: fileData.type });
              dataTransfer.items.add(file);
              console.debug("uploaded");
            } catch (error) {
              console.error("获取文件失败:", error);
            }
          }

          if (dataTransfer.files.length > 0) {
            fileInput.files = dataTransfer.files;
            fileInput.dispatchEvent(new Event("change", { bubbles: true }));
            fileInput.dispatchEvent(new Event("input", { bubbles: true }));
            console.debug("文件上传操作完成");
          }

          await new Promise((resolve) => setTimeout(resolve, 2000));
        }

        await new Promise((resolve) => setTimeout(resolve, 1000));

        // 查找发布按钮
        const buttons = document.querySelectorAll("button");
        const sendButton = Array.from(buttons).find((btn) => btn.textContent?.includes("发动态")) as HTMLButtonElement;
        console.debug("sendButton", sendButton);

        if (sendButton) {
          if (data.isAutoPublish) {
            console.debug("自动发布：点击发布按钮");
            sendButton.dispatchEvent(new Event("click", { bubbles: true }));
          } else {
            console.debug("帖子准备就绪，等待手动发布");
          }
        } else {
          console.debug("未找到'发送'按钮");
        }
      } catch (error) {
        console.error("Maimai 发布过程中出错:", error);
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
