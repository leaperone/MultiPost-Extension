import type { DynamicData, InjectorOutcome, SyncData } from "../common";

// 只能图片或视频，不能同时上传
export async function DynamicLinkedin(data: SyncData): Promise<InjectorOutcome> {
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
      // Telemetry checkpoint: a no-op unless MultiPost's page probe (__mpMark) is installed.
      const report = (step: string, outcome: string, reasonCode?: string): void => {
        try {
          const mark = (globalThis as { __mpMark?: (step: string, outcome: string, reasonCode?: string) => void })
            .__mpMark;
          if (typeof mark === "function") mark(step, outcome, reasonCode);
        } catch {
          /* Telemetry must not break publishing. */
        }
      };
      console.log("LinkedIn 函数被调用");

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
            reject(new Error(`元素未找到 "${selector}" 在 ${timeout}ms 内`));
          }, timeout);
        });
      }

      // 与 waitForElement 相同,但在指定 root（如 Shadow DOM 的 shadowRoot）内查找
      function waitForElementInRoot(selector: string, root: Document | ShadowRoot, timeout = 10000): Promise<Element> {
        return new Promise((resolve, reject) => {
          const existing = root.querySelector(selector);
          if (existing) {
            resolve(existing);
            return;
          }

          const observer = new MutationObserver(() => {
            const element = root.querySelector(selector);
            if (element) {
              resolve(element);
              observer.disconnect();
            }
          });

          observer.observe(root, {
            childList: true,
            subtree: true,
          });

          setTimeout(() => {
            observer.disconnect();
            reject(new Error(`元素未找到 "${selector}" 在 ${timeout}ms 内`));
          }, timeout);
        });
      }

      try {
        const { title, content, images, videos } = data.data as DynamicData;
        const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
        const SHAREBOX_TRIGGER = "div[componentkey='draft-text-replaceable-component']";
        const SHAREBOX_EDITOR = "div[componentkey='ShareBox_textEditor']";
        const DIALOG_SELECTOR = 'dialog[data-testid="dialog"]';
        const MEDIA_BUTTON_SELECTOR =
          'button[aria-label="Media"], button[aria-label="媒体"], button:has(svg#image-medium), button:has(svg#image-outline-medium)';

        // 触发按钮:LinkedIn 改版后 share-box 可能被 web component 包了一层,
        // 优先尝试 componentkey 属性(更稳定),回退到旧的 share-box-feed-entry 类名
        await waitForElement(`${SHAREBOX_TRIGGER}, div.share-box-feed-entry__top-bar`);
        await sleep(500);

        const hasModernTrigger = Boolean(document.querySelector(SHAREBOX_TRIGGER));
        let shareBoxEditor: HTMLElement | null = null;
        if (hasModernTrigger) {
          for (let attempt = 1; attempt <= 4; attempt++) {
            const trigger = document.querySelector<HTMLElement>(SHAREBOX_TRIGGER);
            trigger?.click();
            shareBoxEditor = (await waitForElement(SHAREBOX_EDITOR, 4000).catch(() => null)) as HTMLElement | null;
            if (shareBoxEditor) break;
            await sleep(1000);
          }
        } else {
          const legacyTrigger = document.querySelector<HTMLElement>("div.share-box-feed-entry__top-bar > button");
          console.debug("triggerButton", legacyTrigger);
          if (!legacyTrigger) {
            console.debug("未找到触发按钮");
            report("text_fill", "failed", "execution_failed");
            return __mpFinish(true);
          }
          legacyTrigger.click();
          shareBoxEditor = (await waitForElement(SHAREBOX_EDITOR, 4000).catch(() => null)) as HTMLElement | null;
        }

        // Current LinkedIn composer: a <dialog> with a componentkey text editor and a separate media dialog.
        if (shareBoxEditor) {
          const findMediaDialog = (editor: HTMLElement): Element | null => {
            const composerDialog = editor.closest(DIALOG_SELECTOR);
            return (
              Array.from(document.querySelectorAll(DIALOG_SELECTOR)).find((dialog) => dialog !== composerDialog) ?? null
            );
          };

          const waitForMediaConfirmButton = async (
            editor: HTMLElement,
            timeoutMs: number,
          ): Promise<HTMLButtonElement | null> => {
            const deadline = Date.now() + timeoutMs;
            while (Date.now() < deadline) {
              const confirmButton =
                findMediaDialog(editor)?.querySelector<HTMLButtonElement>("footer button:last-of-type") ?? null;
              if (confirmButton && !confirmButton.disabled) return confirmButton;
              await sleep(500);
            }
            return null;
          };

          const uploadFilesToMediaDialog = async (transfer: DataTransfer, editor: HTMLElement): Promise<boolean> => {
            for (let attempt = 1; attempt <= 5; attempt++) {
              const fileInputs = Array.from(document.querySelectorAll<HTMLInputElement>('input[type="file"]'));
              if (fileInputs.length === 0) {
                await sleep(500);
                continue;
              }
              for (const input of fileInputs) {
                input.files = transfer.files;
                input.dispatchEvent(new Event("change", { bubbles: true }));
                input.dispatchEvent(new Event("input", { bubbles: true }));
              }
              const previewDeadline = Date.now() + 8000;
              while (Date.now() < previewDeadline) {
                if (findMediaDialog(editor)?.querySelector('img[src^="blob:"], video[src^="blob:"]')) {
                  return true;
                }
                await sleep(300);
              }
            }
            return false;
          };

          await sleep(500);
          shareBoxEditor.focus();
          document.execCommand("selectAll", false);
          document.execCommand("insertText", false, title ? `${title}\n${content || ""}` : content || "");
          await sleep(300);
          const expectedText = (content || title || "").trim().slice(0, 20);
          if (!expectedText || shareBoxEditor.innerText.includes(expectedText)) report("text_fill", "succeeded");
          else report("text_fill", "failed", "verify_mismatch");

          const composerDialog = shareBoxEditor.closest(DIALOG_SELECTOR);
          const mediaFiles = [...(images || []), ...(videos || [])].slice(0, 8);
          let mediaAttached = mediaFiles.length === 0;
          if (mediaFiles.length > 0) {
            const mediaButton = document.querySelector<HTMLElement>(MEDIA_BUTTON_SELECTOR);
            if (mediaButton) {
              mediaButton.click();
              await waitForElement('input[type="file"]', 15000).catch(() => null);
              const transfer = new DataTransfer();
              for (const fileData of mediaFiles) {
                try {
                  const response = await fetch(fileData.url);
                  if (!response.ok) throw new Error(`HTTP ${response.status}`);
                  transfer.items.add(new File([await response.arrayBuffer()], fileData.name, { type: fileData.type }));
                } catch (error) {
                  console.error("获取文件失败:", fileData.name, error);
                }
              }
              if (transfer.files.length === mediaFiles.length) {
                const previewLoaded = await uploadFilesToMediaDialog(transfer, shareBoxEditor);
                if (previewLoaded) {
                  // The media editor opens as a second dialog; wait (max 60s) until its confirm button is enabled.
                  const confirm = await waitForMediaConfirmButton(shareBoxEditor, 60000);
                  if (confirm) {
                    confirm.click();
                    await sleep(1000);
                    mediaAttached = true;
                  }
                }
              }
            }
            if (!mediaAttached) console.error("LinkedIn 媒体未能全部添加，已跳过自动发布");
            report(
              "media_upload",
              mediaAttached ? "succeeded" : "failed",
              mediaAttached ? undefined : "upload_timeout",
            );
          }

          const dialogButtons = Array.from(composerDialog?.querySelectorAll<HTMLButtonElement>("button") ?? []).filter(
            (button) => button.innerText.trim(),
          );
          const postButton = dialogButtons[dialogButtons.length - 1];
          if (data.isAutoPublish && !postButton) report("submit", "failed", "submit_not_found");
          if (data.isAutoPublish && postButton && !mediaAttached) report("submit", "skipped", "validation_rejected");
          if (postButton && data.isAutoPublish && mediaAttached) {
            postButton.click();
          } else {
            console.debug("帖子准备就绪，等待手动发布");
          }
          return __mpFinish(true);
        }

        // LinkedIn 改版后把发布框放进了 div#interop-outlet 的 Shadow DOM,
        // 编辑器/发布按钮都在 shadowRoot 内,主 document 查不到。
        // 取 shadowRoot 作为查询根;旧版无 shadow DOM 时回退到 document。
        const outlet = (await waitForElement("div#interop-outlet", 5000).catch(() => null)) as HTMLElement | null;
        const root: Document | ShadowRoot = outlet?.shadowRoot ?? document;

        // 等待编辑器出现
        await waitForElementInRoot('div.ql-editor[contenteditable="true"]', root);
        await new Promise((resolve) => setTimeout(resolve, 500));

        // 编辑器:不依赖 data-placeholder 文案,直接取 contenteditable 的 ql-editor
        const editor = root.querySelector('div.ql-editor[contenteditable="true"]') as HTMLDivElement | null;

        console.debug("qlEditor", editor);
        if (!editor) {
          console.debug("未找到编辑器元素");
          report("text_fill", "failed", "execution_failed");
          return __mpFinish(true);
        }

        // 处理内容输入
        editor.focus();
        const textContent = title ? `${title}\n${content}` : content || "";
        editor.innerText = textContent;
        editor.dispatchEvent(new Event("input", { bubbles: true }));
        editor.dispatchEvent(new Event("change", { bubbles: true }));

        await new Promise((resolve) => setTimeout(resolve, 500));

        // 处理图片和视频上传
        const mediaFiles = [...(images || []), ...(videos || [])];
        if (mediaFiles.length > 0) {
          const dataTransfer = new DataTransfer();

          for (let i = 0; i < mediaFiles.length; i++) {
            if (i >= 8) {
              console.debug("Linkedin 最多支持 8 张 ，跳过");
              break;
            }
            const fileData = mediaFiles[i];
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

          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: dataTransfer,
          });
          editor.dispatchEvent(pasteEvent);
          console.debug("文件上传操作完成");
        }

        // 等待上传完成
        await new Promise((resolve) => setTimeout(resolve, 5000));

        // 处理发布按钮
        const sendButton = root.querySelector("button.share-actions__primary-action") as HTMLButtonElement;
        console.debug("sendButton", sendButton);
        if (sendButton) {
          if (data.isAutoPublish) {
            console.debug("自动发布：点击发布按钮");
            sendButton.click();
          } else {
            console.debug("帖子准备就绪，等待手动发布");
          }
        } else {
          console.debug("未找到'发送'按钮");
          if (data.isAutoPublish) report("submit", "failed", "submit_not_found");
        }
      } catch (error) {
        console.error("LinkedIn 发布过程中出错:", error);
        report("text_fill", "failed", "execution_failed");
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
