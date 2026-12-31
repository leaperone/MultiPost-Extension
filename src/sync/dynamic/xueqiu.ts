import type { DynamicData, FileData, InjectorOutcome, SyncData } from "../common";

// 只支持图文，不支持视频
export async function DynamicXueqiu(data: SyncData): Promise<InjectorOutcome> {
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
      const { title, content, images, videos, tags } = data.data as DynamicData;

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

      async function waitForElementOptional(selector: string, timeout = 10000): Promise<Element | null> {
        return waitForElement(selector, timeout).catch(() => null);
      }

      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

      async function waitForCondition<T>(
        check: () => T | null | undefined | false,
        timeout = 10000,
        interval = 200,
      ): Promise<T | null> {
        const deadline = Date.now() + timeout;
        for (;;) {
          const value = check();
          if (value != null && value !== false) return value;
          if (Date.now() >= deadline) return null;
          await sleep(interval);
        }
      }

      function findDynamicEditorContainer(root: ParentNode = document): HTMLElement | null {
        return root.querySelector<HTMLElement>(".editor-container");
      }

      function findDynamicEditor(container: ParentNode): HTMLDivElement | null {
        return container.querySelector<HTMLDivElement>('div.medium-editor-element[contenteditable="true"]');
      }

      function findDynamicUploadInput(container: ParentNode): HTMLInputElement | null {
        return container.querySelector<HTMLInputElement>('form[target="uploadFrame"] input[type="file"]');
      }

      function findDynamicSubmitButton(container: ParentNode): HTMLAnchorElement | null {
        const buttons = Array.from(
          container.querySelectorAll<HTMLAnchorElement>(".lite-editor__toolbar__post a.lite-editor__submit"),
        );
        const matched = buttons.find(
          (btn) => !btn.classList.contains("award") && btn.textContent?.trim().includes("发布"),
        );
        if (matched) return matched;
        return container.querySelector<HTMLAnchorElement>('a[class="lite-editor__submit"]');
      }

      async function getUploadFileInput(container: ParentNode): Promise<HTMLInputElement | null> {
        const direct = findDynamicUploadInput(container);
        if (direct) return direct;

        const formSelector = 'form[target="uploadFrame"]';
        const inputSelector = 'input[type="file"]';
        const scopedSelector = `${formSelector} ${inputSelector}`;
        const existingForm = document.querySelector(formSelector) as HTMLFormElement | null;
        if (existingForm) {
          return (
            (existingForm.querySelector(inputSelector) as HTMLInputElement | null) ||
            ((await waitForElementOptional(scopedSelector, 3000)) as HTMLInputElement | null)
          );
        }

        const scopedInput = (await waitForElementOptional(scopedSelector, 3000)) as HTMLInputElement | null;
        const form = document.querySelector(formSelector) as HTMLFormElement | null;
        if (form) {
          return scopedInput || (form.querySelector(inputSelector) as HTMLInputElement | null);
        }

        return (
          (document.querySelector(inputSelector) as HTMLInputElement | null) ||
          ((await waitForElementOptional(inputSelector, 3000)) as HTMLInputElement | null)
        );
      }

      async function uploadFiles(container: ParentNode, files: File[]): Promise<boolean> {
        if (files.length === 0) return false;

        const fileInput = await getUploadFileInput(container);
        if (!fileInput) {
          console.error("media requested but upload input not found");
          return false;
        }

        const dataTransfer = new DataTransfer();
        for (const file of files) {
          dataTransfer.items.add(file);
        }

        fileInput.files = dataTransfer.files;
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
        fileInput.dispatchEvent(new Event("input", { bubbles: true }));
        console.debug("文件上传操作完成");
        return true;
      }

      function isImageFileData(file: FileData): boolean {
        const mime = (file.type || "").toLowerCase();
        if (mime.startsWith("image/")) return true;
        if (mime.startsWith("video/") || mime === "application/pdf") return false;

        const hasCommonImageExtension = /\.(gif|jpe?g|png|webp)$/i.test(file.name);
        return (!mime || mime === "application/octet-stream") && hasCommonImageExtension;
      }

      function countUploadedImages(scope: ParentNode): number {
        return scope.querySelectorAll(".img-single-upload img, img.ke_img, .img-single-upload").length;
      }

      try {
        // 优先定位 .editor-container；兼容旧版直接全局查找
        const container = (await waitForCondition(() => findDynamicEditorContainer(document), 15000)) ?? document;
        await sleep(500);

        let inputElement = findDynamicEditor(container);
        if (!inputElement) {
          const placeholder =
            container.querySelector<HTMLElement>(".fake-placeholder") ??
            document.querySelector<HTMLElement>('div[class="fake-placeholder"]');
          placeholder?.click();
          inputElement = await waitForCondition(() => findDynamicEditor(container), 10000);
        }
        if (!inputElement) {
          console.error("未找到雪球动态文本输入框");
          return __mpFinish(true);
        }

        const tagSuffix = tags?.length ? ` ${tags.map((t) => `$${t}`).join(" ")}` : "";
        const fullContent = `${title ? `${title}\n` : ""}${content || ""}${tagSuffix}`;

        inputElement.innerHTML = "";
        await sleep(300);
        inputElement.focus();

        if (fullContent) {
          const pasteEvent = new ClipboardEvent("paste", {
            bubbles: true,
            cancelable: true,
            clipboardData: new DataTransfer(),
          });
          pasteEvent.clipboardData?.setData("text/plain", fullContent);
          inputElement.dispatchEvent(pasteEvent);
          await sleep(500);

          // 粘贴被拦截或未生效时，依次回退到 execCommand 和 innerText
          if (!inputElement.textContent?.trim()) {
            inputElement.focus();
            const inserted = document.execCommand?.("insertText", false, fullContent);
            if (!inserted && !inputElement.textContent?.trim()) {
              inputElement.innerText = fullContent;
              inputElement.dispatchEvent(new Event("input", { bubbles: true }));
            }
            await sleep(500);
          }
        }

        console.debug("成功填入雪球内容");

        const requestedMediaCount = (images?.length ?? 0) + (videos?.length ?? 0);
        let attachedMediaCount = 0;

        // Upload images.
        if (images && images.length > 0) {
          const imageFiles: File[] = [];
          for (const file of images) {
            if (!isImageFileData(file)) {
              console.debug("跳过非图片文件:", file);
              continue;
            }

            try {
              let imageFile: File;
              try {
                const response = await fetch(file.url);
                if (!response.ok) {
                  throw new Error(`Failed to fetch image "${file.name}": ${response.status} ${response.statusText}`);
                }
                const blob = await response.blob();
                const fileType = file.type || blob.type;
                if (!isImageFileData({ ...file, type: fileType })) {
                  console.debug("跳过非图片文件:", file);
                  continue;
                }
                imageFile = new File([blob], file.name, { type: fileType });
              } catch {
                const response = await fetch(file.url);
                if (!response.ok) {
                  throw new Error(`Failed to fetch image "${file.name}": ${response.status} ${response.statusText}`);
                }
                const arrayBuffer = await response.arrayBuffer();
                const fileType = file.type;
                if (!isImageFileData({ ...file, type: fileType })) {
                  console.debug("跳过非图片文件:", file);
                  continue;
                }
                imageFile = new File([arrayBuffer], file.name, { type: fileType });
              }
              if (imageFile.size === 0) {
                console.warn("跳过空图片文件:", file);
                continue;
              }
              imageFiles.push(imageFile);
            } catch (error) {
              console.error("获取图片失败:", error);
            }
          }

          if (imageFiles.length > 0) {
            const beforeImgCount = container.querySelectorAll(".img-single-upload img, img.ke_img").length;
            const beforeSlotCount = countUploadedImages(container);
            const uploaded = await uploadFiles(container, imageFiles);
            if (uploaded) {
              const expectedImgs = beforeImgCount + imageFiles.length;
              const expectedSlots = beforeSlotCount + imageFiles.length;
              const waitTimeout = Math.max(10000, 5000 * imageFiles.length);
              const confirmed = await waitForCondition(
                () =>
                  container.querySelectorAll(".img-single-upload img, img.ke_img").length >= expectedImgs ||
                  countUploadedImages(container) >= expectedSlots ||
                  null,
                waitTimeout,
                300,
              );
              if (confirmed) {
                attachedMediaCount = imageFiles.length;
                await sleep(500);
              } else {
                const addedImgs =
                  container.querySelectorAll(".img-single-upload img, img.ke_img").length - beforeImgCount;
                const addedSlots = countUploadedImages(container) - beforeSlotCount;
                attachedMediaCount = Math.max(0, Math.min(imageFiles.length, Math.max(addedImgs, addedSlots)));
                console.error("image upload confirmation failed");
              }
            }
          }
        }

        console.debug("成功填入雪球内容和图片");

        if (data.isAutoPublish && requestedMediaCount > 0 && attachedMediaCount !== requestedMediaCount) {
          console.error(
            `only ${attachedMediaCount} of ${requestedMediaCount} requested media attached; skipping auto-publish to avoid an incomplete post`,
          );
          return __mpFinish(true);
        }

        if (data.isAutoPublish) {
          const submitButton = findDynamicSubmitButton(container) ?? findDynamicSubmitButton(document);
          if (!submitButton) {
            console.error("未找到'发布'按钮");
            return __mpFinish(true);
          }

          const enabledButton = await waitForCondition(
            () => (submitButton.classList.contains("disabled") ? null : submitButton),
            10000,
            200,
          );
          if (!enabledButton) {
            console.warn("发布按钮仍处于禁用状态，跳过自动点击");
            return __mpFinish(true);
          }

          enabledButton.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
          console.log("发送按钮已点击");
          await sleep(3000);
          window.location.reload();
        }
      } catch (error) {
        console.error("填入雪球内容或上传图片时出错:", error);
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
