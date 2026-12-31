import type { ArticleData, FileData, InjectorOutcome, SyncData } from "~sync/common";

export async function ArticleEastmoney(data: SyncData): Promise<InjectorOutcome> {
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
      function getCookie(name: string): string {
        return (
          document.cookie
            .split("; ")
            .find((item) => item.startsWith(`${name}=`))
            ?.split("=")[1] || ""
        );
      }

      async function uploadImage(fileData: FileData): Promise<string | null> {
        const source = await fetch(fileData.url);
        const blob = await source.blob();
        const formData = new FormData();
        formData.append("file", new File([blob], fileData.name, { type: fileData.type || blob.type }));
        formData.append("ctoken", getCookie("ct"));
        formData.append("utoken", getCookie("ut"));

        try {
          const response = await fetch("https://gbapi.eastmoney.com/iimage/image?platform=", {
            method: "POST",
            body: formData,
          });
          if (!response.ok) return null;
          const result = await response.json();
          return result?.data?.url || null;
        } catch (error) {
          console.debug("正文图片上传失败:", error);
          return null;
        }
      }

      // 处理文章内容中的图片
      async function processContent(htmlContent: string, imageFiles: FileData[]): Promise<string> {
        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlContent, "text/html");

        for (const image of Array.from(doc.getElementsByTagName("img"))) {
          const sourceUrl = image.getAttribute("src");
          const fileData = imageFiles.find((file) => file.url === sourceUrl);
          if (!fileData) continue;
          const uploadedUrl = await uploadImage(fileData);
          if (uploadedUrl) image.setAttribute("src", uploadedUrl);
        }
        return doc.body.innerHTML;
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

      // 发布文章
      async function publishArticle(syncData: SyncData, updateTipFn: (message: string) => void): Promise<void> {
        const __mpRun = async () => {
          const articleData = syncData.data as ArticleData;
          articleData.htmlContent = await processContent(articleData.htmlContent, articleData.images || []);

          // 等待标题输入框加载
          await waitForElement('input[placeholder="标题(1-64字)"]');
          await new Promise((resolve) => setTimeout(resolve, 1000));

          // 填写标题
          const titleInput = document.querySelector('input[placeholder="标题(1-64字)"]') as HTMLInputElement;
          if (titleInput) {
            titleInput.value = articleData.title?.slice(0, 64);
            titleInput.dispatchEvent(new Event("input", { bubbles: true }));
            titleInput.dispatchEvent(new Event("change", { bubbles: true }));
          }

          console.debug("titleTextarea", titleInput, titleInput?.value, articleData.title?.slice(0, 100));

          // 获取编辑器元素
          const editor = document.querySelector('div.ProseMirror[contenteditable="true"]') as HTMLElement;
          console.debug("qlEditor", editor);

          if (!editor) {
            console.debug("未找到编辑器元素");
            return;
          }

          // 点击编辑器并粘贴内容
          editor.click();
          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          pasteEvent.clipboardData.setData("text/html", articleData.htmlContent || "");
          editor.dispatchEvent(pasteEvent);
          editor.dispatchEvent(new Event("input", { bubbles: true }));
          editor.dispatchEvent(new Event("change", { bubbles: true }));

          // 等待内容加载
          await new Promise((resolve) => setTimeout(resolve, 5000));
          updateTipFn("准备上传封面...");

          // 处理封面图片上传
          const selectCoverImg = document.querySelector("div.select-cover-img") as HTMLElement;
          console.debug("selectCoverImg", selectCoverImg);

          if (selectCoverImg) {
            selectCoverImg.click();
            await new Promise((resolve) => setTimeout(resolve, 1000));

            // 切换到上传标签
            const tabUpload = document.querySelector('div#tab-upload[aria-controls="pane-upload"]') as HTMLElement;
            console.debug("tabUpload", tabUpload);

            if (tabUpload) {
              tabUpload.click();
              await new Promise((resolve) => setTimeout(resolve, 1000));

              // 获取文件上传输入框
              const fileInputs = document.querySelectorAll("input#upload_input");
              console.debug("fileInputs", fileInputs);

              const fileInput = fileInputs[fileInputs.length - 1] as HTMLInputElement;
              console.debug("fileInput", fileInput);

              // 上传封面图片
              const dataTransfer = new DataTransfer();
              const coverFile = articleData.cover;
              console.debug("try upload file", coverFile);

              const response = await fetch(coverFile.url);
              const arrayBuffer = await response.arrayBuffer();
              const file = new File([arrayBuffer], coverFile.name, { type: coverFile.type });

              dataTransfer.items.add(file);
              console.debug("uploaded");

              if (dataTransfer.files.length > 0) {
                fileInput.files = dataTransfer.files;

                const changeEvent = new Event("change", { bubbles: true });
                fileInput.dispatchEvent(changeEvent);

                const inputEvent = new Event("input", { bubbles: true });
                fileInput.dispatchEvent(inputEvent);

                console.debug("文件上传操作完成");
                await new Promise((resolve) => setTimeout(resolve, 3000));
              }
            }
          }

          // 勾选阅读协议
          const checkIcon = document.querySelector("footer.read_item > i.check-icon:not(.on)") as HTMLElement;
          console.debug("checkIcon", checkIcon);
          if (checkIcon) {
            checkIcon.click();
            await new Promise((resolve) => setTimeout(resolve, 500));
          }

          // 发布按钮
          const sendButton = document.querySelector(
            "div.button_publish.item.editor-btn.editor-main-btn",
          ) as HTMLElement;
          console.debug("sendButton", sendButton);

          if (sendButton) {
            if (syncData?.isAutoPublish) {
              console.debug("sendButton clicked");
              const clickEvent = new Event("click", { bubbles: true });
              sendButton.dispatchEvent(clickEvent);
            }
          } else {
            console.debug("未找到'发送'按钮");
          }
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("submit", __mpRun, "unknown");
        return __mpRun();
      }

      // 更新提示
      function updateTip(message: string) {
        const tipElement = tip.querySelector(".float-tip") as HTMLDivElement;
        if (tipElement) {
          tipElement.textContent = message;
        }
      }

      // 主流程
      const host = document.createElement("div") as HTMLDivElement;
      const tip = document.createElement("div") as HTMLDivElement;

      try {
        // 添加漂浮提示
        host.style.position = "fixed";
        host.style.bottom = "20px";
        host.style.right = "20px";
        host.style.zIndex = "9999";
        document.body.appendChild(host);

        const shadow = host.attachShadow({ mode: "open" });

        tip.innerHTML = `
      <style>
        .float-tip {
          background: #1e293b;
          color: white;
          padding: 12px 16px;
          border-radius: 8px;
          font-size: 14px;
          box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);
          animation: slideIn 0.3s ease-out;
        }
        @keyframes slideIn {
          from {
            transform: translateY(100%);
            opacity: 0;
          }
          to {
            transform: translateY(0);
            opacity: 1;
          }
        }
      </style>
      <div class="float-tip">
        正在同步文章到东方财富...
      </div>
    `;
        shadow.appendChild(tip);

        // 发布文章
        await publishArticle(data, updateTip);

        // 延迟移除提示
        setTimeout(() => {
          if (document.body.contains(host)) {
            document.body.removeChild(host);
          }
        }, 3000);
      } catch (error) {
        if (document.body.contains(host)) {
          const floatTip = tip.querySelector(".float-tip") as HTMLDivElement;
          floatTip.textContent = "同步失败，请重试";
          floatTip.style.backgroundColor = "#dc2626";

          setTimeout(() => {
            document.body.removeChild(host);
          }, 3000);
        }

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
