import type { DynamicData, FileData, InjectorOutcome, SyncData } from "../common";

interface OkjikeConfig {
  selectedTopic: string;
  historyTopics: string[];
}

// Prefer image posts.
export async function DynamicOkjike(data: SyncData): Promise<InjectorOutcome> {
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
      const { title, content, images, tags } = data.data as DynamicData;
      const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

      // Wait for an element without throwing on timeout.
      function waitForElement(selector: string, timeout = 10000): Promise<Element | null> {
        return new Promise((resolve) => {
          const element = document.querySelector(selector);
          if (element) {
            resolve(element);
            return;
          }

          let timeoutId: ReturnType<typeof setTimeout> | undefined = undefined;
          const observer = new MutationObserver(() => {
            const element = document.querySelector(selector);
            if (element) {
              if (timeoutId) clearTimeout(timeoutId);
              observer.disconnect();
              resolve(element);
            }
          });

          observer.observe(document.body, {
            childList: true,
            subtree: true,
          });

          timeoutId = setTimeout(() => {
            observer.disconnect();
            console.warn(`Element with selector "${selector}" not found within ${timeout}ms`);
            resolve(null);
          }, timeout);
        });
      }

      function getUploadingStatus() {
        return Array.from(document.querySelectorAll('div[role="status"]')).find((element) =>
          element.textContent?.includes("正在上传"),
        );
      }

      async function waitForImageUploadToFinish(timeout = 63000, interval = 500): Promise<boolean> {
        const deadline = Date.now() + timeout;
        const firstCheckDeadline = Date.now() + 3000;
        let sawUploading = false;

        while (Date.now() < deadline) {
          const uploadingStatus = getUploadingStatus();
          console.debug("Jike uploading status:", uploadingStatus);
          if (uploadingStatus) {
            sawUploading = true;
            await sleep(interval);
            continue;
          }

          if (sawUploading || Date.now() >= firstCheckDeadline) {
            return true;
          }

          await sleep(250);
        }

        return !getUploadingStatus();
      }

      function getUploadRoot(editor: HTMLElement): HTMLElement {
        const uploadRoot = editor.closest("form") || editor.closest('[role="dialog"]');
        if (uploadRoot instanceof HTMLElement) return uploadRoot;

        return editor.parentElement?.parentElement || editor.parentElement || editor;
      }

      function countAttachedImagePreviews(editor: HTMLElement) {
        const root = getUploadRoot(editor);
        const previewImages = Array.from(root.querySelectorAll<HTMLImageElement>("img")).filter((image) =>
          Boolean(image.currentSrc || image.getAttribute("src")),
        );

        return new Set(previewImages).size;
      }

      async function createImageFiles(fileInfos: FileData[]) {
        const imageFiles: File[] = [];
        const limitedFileInfos = fileInfos.slice(0, 9);

        if (fileInfos.length > limitedFileInfos.length) {
          console.debug("Jike supports up to 9 images; skipping extra images");
        }

        for (const fileInfo of limitedFileInfos) {
          try {
            const response = await fetch(fileInfo.url);
            if (!response.ok) {
              console.error(`Failed to fetch image "${fileInfo.name}": ${response.status} ${response.statusText}`);
              continue;
            }

            const blob = await response.blob();
            const fileType = fileInfo.type || blob.type;
            imageFiles.push(new File([blob], fileInfo.name, { type: fileType }));
          } catch (error) {
            console.error("Failed to prepare Jike image:", error);
          }
        }

        return imageFiles;
      }

      async function uploadFilesByPaste(editor: HTMLElement, files: File[]) {
        if (files.length === 0) return 0;

        const attachedBefore = countAttachedImagePreviews(editor);
        const dataTransfer = new DataTransfer();
        for (const file of files) {
          dataTransfer.items.add(file);
        }

        try {
          editor.focus();
          const imagePasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: dataTransfer,
          });
          editor.dispatchEvent(imagePasteEvent);
        } catch (error) {
          console.error("Jike paste-based image upload failed:", error);
          return 0;
        }

        const uploadFinished = await waitForImageUploadToFinish();
        if (!uploadFinished) {
          console.error("Jike image upload did not finish before timeout");
          return 0;
        }

        const attachedAfter = countAttachedImagePreviews(editor);
        const attachedCount = Math.max(0, attachedAfter - attachedBefore);
        if (attachedCount > 0) {
          return Math.min(attachedCount, files.length);
        }

        console.debug("No Jike paste upload evidence detected; trying file input fallback");
        return 0;
      }

      async function uploadFilesByInput(editor: HTMLElement, files: File[]) {
        if (files.length === 0) return 0;

        const fileInput = document.querySelector('input[type="file"]') as HTMLInputElement | null;
        if (!fileInput) {
          console.error("media requested but upload input not found");
          return 0;
        }

        const attachedBefore = countAttachedImagePreviews(editor);
        const dataTransfer = new DataTransfer();
        for (const file of files) {
          dataTransfer.items.add(file);
        }

        try {
          fileInput.files = dataTransfer.files;
          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));
        } catch (error) {
          console.error("Jike file input image upload fallback failed:", error);
          return 0;
        }

        const uploadFinished = await waitForImageUploadToFinish();
        if (!uploadFinished) {
          console.error("Jike image upload did not finish before timeout");
          return 0;
        }

        const attachedAfter = countAttachedImagePreviews(editor);
        const attachedCount = Math.max(0, attachedAfter - attachedBefore);
        if (attachedCount > 0) {
          return Math.min(attachedCount, files.length);
        }

        console.error("media requested but no attached image was detected");
        return 0;
      }

      // Handle topic selection.
      async function handleTopicSelection(topic: string): Promise<boolean> {
        const wanted = topic.trim();
        const pollFor = async <T>(
          probe: () => T | null | undefined,
          timeout: number,
          interval = 200,
        ): Promise<T | null> => {
          const started = Date.now();
          while (Date.now() - started < timeout) {
            const found = probe();
            if (found) return found;
            await sleep(interval);
          }
          return null;
        };
        // The circle is committed once the picker collapses to a label showing the chosen circle.
        const isSelected = () => {
          const container = document.querySelector('div[name="topic"]');
          return Boolean(
            container &&
              !container.querySelector("input") &&
              container.firstElementChild?.textContent?.trim() === wanted,
          );
        };

        const topicInput = await pollFor(
          () => document.querySelector<HTMLInputElement>('div[name="topic"] input, input[placeholder="未选择圈子"]'),
          15000,
        );
        if (!topicInput) {
          if (isSelected()) return true;
          console.error("未找到圈子输入框");
          return false;
        }

        // Jike's input is React-controlled; write through the native setter so the search runs.
        const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
        topicInput.focus();
        if (setValue) setValue.call(topicInput, wanted);
        else topicInput.value = wanted;
        topicInput.dispatchEvent(new Event("input", { bubbles: true }));
        topicInput.dispatchEvent(new Event("change", { bubbles: true }));

        const menu = topicInput.parentElement?.parentElement?.nextElementSibling;
        const option = await pollFor(
          () =>
            Array.from(menu?.children ?? []).find((item) => item.textContent?.trim() === wanted) as
              | HTMLElement
              | undefined,
          15000,
        );
        if (!option) {
          // Never fall back to another circle: posting into the wrong circle is worse than leaving it unselected.
          console.error("未找到指定圈子:", wanted);
          return false;
        }
        option.click();
        const confirmed = Boolean(await pollFor(() => (isSelected() ? true : null), 5000));
        if (!confirmed) console.error("圈子选择未生效:", wanted);
        return confirmed;
      }

      async function fillContent() {
        await waitForElement('form div[contenteditable="true"], div[contenteditable="true"][role="textbox"]');
        const inputElement =
          document.querySelector<HTMLDivElement>('form div[contenteditable="true"]') ??
          document.querySelector<HTMLDivElement>('div[contenteditable="true"][role="textbox"]');
        if (!inputElement) {
          console.error("Jike editor not found");
          report("text_fill", "failed", "execution_failed");
          return null;
        }

        const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}`).join(" ")}` : "";
        const fullContent = `${title}\n${content}${tagSuffix}`;
        const pasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        pasteEvent.clipboardData.setData("text/plain", fullContent);
        inputElement.focus();
        inputElement.dispatchEvent(pasteEvent);
        report("text_fill", "succeeded");
        return inputElement;
      }

      async function uploadFiles(editor: HTMLElement) {
        const files = await createImageFiles(images || []);
        if (files.length === 0) return 0;

        const pastedCount = await uploadFilesByPaste(editor, files);
        if (pastedCount > 0) return pastedCount;

        return await uploadFilesByInput(editor, files);
      }

      try {
        const editor = await fillContent();
        if (!editor) return __mpFinish(true);

        const requestedImageCount = Math.min(images?.length ?? 0, 9);
        let attachedImageCount = 0;

        if (images && images.length > 0) {
          attachedImageCount = await uploadFiles(editor);
        }

        const platform = data.platforms.find((p) => p.name === "DYNAMIC_OKJIKE");
        const selectedTopic = (platform?.extraConfig as OkjikeConfig)?.selectedTopic || "";
        const topicSelected = selectedTopic ? await handleTopicSelection(selectedTopic) : true;
        if (selectedTopic)
          report("verify", topicSelected ? "succeeded" : "failed", topicSelected ? undefined : "verify_mismatch");
        if (requestedImageCount > 0) {
          report(
            "media_upload",
            attachedImageCount === requestedImageCount ? "succeeded" : "failed",
            attachedImageCount === requestedImageCount ? undefined : "execution_failed",
          );
        }

        if (data.isAutoPublish) {
          if (!topicSelected) {
            console.error("requested Jike circle was not selected; skipping auto-publish");
            report("submit", "skipped", "validation_rejected");
            return __mpFinish(true);
          }

          if (requestedImageCount > 0 && attachedImageCount !== requestedImageCount) {
            console.error(
              `only ${attachedImageCount} of ${requestedImageCount} requested images attached; skipping auto-publish to avoid an incomplete post`,
            );
            report("submit", "skipped", "validation_rejected");
            return __mpFinish(true);
          }

          if (requestedImageCount > 0) {
            const uploadFinished = await waitForImageUploadToFinish();
            if (!uploadFinished) {
              console.error("Jike image upload did not finish before auto-publish");
              report("media_upload", "failed", "upload_timeout");
              return __mpFinish(true);
            }
          }

          const buttons = document.querySelectorAll("button");
          const publishButton = Array.from(buttons).find((button) =>
            button.textContent?.includes("发送"),
          ) as HTMLButtonElement;

          if (publishButton) {
            let attempts = 0;
            while (publishButton.disabled && attempts < 10) {
              await sleep(3000);
              attempts++;
              console.log(`等待发布按钮可用... 尝试 ${attempts}/10`);
            }

            if (publishButton.disabled) {
              console.error("发布按钮在10次尝试后仍被禁用");
              report("submit", "failed", "execution_failed");
              return __mpFinish(true);
            }

            console.log("点击发布按钮");
            publishButton.click();
          } else {
            report("submit", "failed", "submit_not_found");
          }
        }
      } catch (error) {
        console.error("发布过程中出错:", error);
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
