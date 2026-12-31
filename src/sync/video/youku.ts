import type { FileData, InjectorOutcome, SyncData, VideoData } from "../common";

export async function VideoYouku(data: SyncData): Promise<InjectorOutcome> {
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
      function waitForElement(selector: string, timeout = 60000): Promise<Element> {
        return new Promise((resolve, reject) => {
          const exist = document.querySelector(selector);
          if (exist) {
            resolve(exist);
            return;
          }
          let timer = 0;
          const observer = new MutationObserver(() => {
            const found = document.querySelector(selector);
            if (found) {
              window.clearTimeout(timer);
              observer.disconnect();
              resolve(found);
            }
          });
          observer.observe(document.body || document.documentElement, { childList: true, subtree: true });
          timer = window.setTimeout(() => {
            observer.disconnect();
            reject(new Error(`Element with selector "${selector}" not found within ${timeout}ms`));
          }, timeout);
        });
      }

      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

      function isVisible(element: Element): boolean {
        const style = window.getComputedStyle(element);
        return style.display !== "none" && style.visibility !== "hidden" && element.getClientRects().length > 0;
      }

      function findCropDialogRoot(cropIcon: HTMLElement): HTMLElement {
        const dialogRoot = cropIcon.closest(
          '[role="dialog"], div[class*="modal"], div[class*="Modal"], div[class*="dialog"], div[class*="Dialog"], div[class*="drawer"], div[class*="Drawer"]',
        ) as HTMLElement | null;
        if (dialogRoot) return dialogRoot;

        let root = cropIcon.parentElement;
        while (root && root !== document.body) {
          if (root.querySelector("button")) return root;
          root = root.parentElement;
        }

        return cropIcon.parentElement ?? document.body;
      }

      async function waitForCropDialog(
        existingCropIcons: Set<Element>,
        timeout = 5000,
      ): Promise<{
        cropIcon: HTMLElement;
        root: HTMLElement;
      } | null> {
        const deadline = Date.now() + timeout;
        while (Date.now() < deadline) {
          const cropIcons = Array.from(document.querySelectorAll("img.bi-cropper-cropBtnIcon")) as HTMLElement[];
          const cropIcon = cropIcons.find(
            (icon) => !existingCropIcons.has(icon) && isVisible(findCropDialogRoot(icon)),
          );
          if (cropIcon) {
            return {
              cropIcon,
              root: findCropDialogRoot(cropIcon),
            };
          }
          await sleep(200);
        }
        return null;
      }

      function findButtonByText(root: ParentNode, text: string): HTMLButtonElement | undefined {
        return Array.from(root.querySelectorAll("button")).find((button) => button.textContent?.trim() === text);
      }

      async function waitForButtonByText(
        root: ParentNode,
        text: string,
        timeout = 3000,
      ): Promise<HTMLButtonElement | null> {
        const deadline = Date.now() + timeout;
        while (Date.now() < deadline) {
          const button = findButtonByText(root, text);
          if (button) return button;
          await sleep(200);
        }
        return null;
      }

      async function injectCoverFile(input: HTMLInputElement, file: FileData): Promise<boolean> {
        if (file.type && !file.type.startsWith("image/")) return false;

        const cBuf = await (await fetch(file.url)).arrayBuffer();
        const coverFile = new File([cBuf], file.name, { type: file.type || "image/png" });
        const cdt = new DataTransfer();
        cdt.items.add(coverFile);
        input.files = cdt.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        input.dispatchEvent(new Event("input", { bubbles: true }));
        return true;
      }

      async function uploadCoverImage(file: FileData, index: number): Promise<void> {
        const coverInputs = document.querySelectorAll(
          "input[type='file'][id*='-imgUpload']",
        ) as NodeListOf<HTMLInputElement>;
        const coverInput = coverInputs[index];
        if (!coverInput) return;

        const existingCropIcons = new Set(document.querySelectorAll("img.bi-cropper-cropBtnIcon"));
        if (!(await injectCoverFile(coverInput, file))) return;
        await sleep(3000);

        const cropDialog = await waitForCropDialog(existingCropIcons);
        const fallbackCropIcon = !cropDialog
          ? (document.querySelector("img.bi-cropper-cropBtnIcon") as HTMLElement | null)
          : null;
        const activeCropIcon = cropDialog?.cropIcon ?? fallbackCropIcon;
        const activeRoot: ParentNode = cropDialog?.root ?? document;
        if (!activeCropIcon) return;

        (activeCropIcon.parentElement ?? activeCropIcon).click();
        await sleep(1000);

        const doneBtn = (await waitForButtonByText(activeRoot, "确 定")) ?? findButtonByText(document, "确 定");
        doneBtn?.click();
        if (doneBtn) await sleep(1000);

        const confirmBtn = (await waitForButtonByText(activeRoot, "确 认")) ?? findButtonByText(document, "确 认");
        confirmBtn?.click();
        if (confirmBtn) await sleep(3000);
      }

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

      async function selectSelfDeclaration(): Promise<void> {
        const noMarkLabel = "作品无需标注";
        const selectContainer = await waitForCondition(
          () => document.querySelector("input#selfDeclaration")?.closest(".ant-select") || null,
          10000,
        );
        if (!selectContainer) return;

        const currentValue = selectContainer.querySelector(".ant-select-selection-item")?.textContent?.trim();
        if (currentValue === noMarkLabel) return;

        const selector = selectContainer.querySelector(".ant-select-selector");
        selector?.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true }));

        const option = await waitForCondition(
          () =>
            document
              .getElementById("selfDeclaration_list")
              ?.closest(".ant-select-dropdown")
              ?.querySelector<HTMLElement>(`.ant-select-item-option[title="${noMarkLabel}"]`) || null,
          5000,
        );
        if (option) {
          option.click();
          await waitForCondition(() => !selectContainer.classList.contains("ant-select-open"), 3000);
        }
      }

      async function publishIfAutoEnabled(): Promise<void> {
        if (data.isAutoPublish !== true) return;

        // Re-query while polling so rerenders do not leave us holding a stale button.
        const findPublishButton = () =>
          Array.from(document.querySelectorAll("button")).find((button) => button.textContent?.includes("发布"));

        let publishButton = findPublishButton();
        for (let i = 0; i < 60; i++) {
          publishButton = findPublishButton();
          if (publishButton && publishButton.getAttribute("aria-disabled") !== "true") break;
          await new Promise((resolve) => setTimeout(resolve, 1000));
        }

        if (!publishButton) {
          console.debug('未找到"发布"按钮');
          return;
        }
        if (publishButton.getAttribute("aria-disabled") === "true") {
          console.debug("发布按钮仍不可用，跳过自动发布");
          return;
        }

        console.debug("sendButton clicked");
        publishButton.dispatchEvent(new Event("click", { bubbles: true }));
      }

      try {
        const { title, content, video, tags, cover, horizontalCover, description } = data.data as VideoData;
        if (!video) {
          console.error("优酷：未提供视频文件");
          return __mpFinish(true);
        }

        // Upload video.
        const fileInput = (await waitForElement('input[type="file"]')) as HTMLInputElement;
        const ext = video.name.split(".").pop() || "mp4";
        const fileName = `${title}.${ext}`;
        let videoFile: File;
        try {
          const res = await fetch(video.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const blob = await res.blob();
          videoFile = new File([blob], fileName, { type: video.type || blob.type || "video/mp4" });
        } catch {
          const res = await fetch(video.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const buf = await res.arrayBuffer();
          videoFile = new File([buf], fileName, { type: video.type || "video/mp4" });
        }
        const dt = new DataTransfer();
        dt.items.add(videoFile);
        fileInput.files = dt.files;
        fileInput.dispatchEvent(new Event("change", { bubbles: true }));
        fileInput.dispatchEvent(new Event("input", { bubbles: true }));

        await waitForElement("input#title", 30000).catch(() => null);
        await new Promise((resolve) => setTimeout(resolve, 3000));

        // Fill title.
        const titleInput = document.querySelector("input#title") as HTMLInputElement | null;
        if (titleInput && title) {
          titleInput.focus();
          titleInput.value = title;
          titleInput.dispatchEvent(new Event("input", { bubbles: true }));
          titleInput.dispatchEvent(new Event("change", { bubbles: true }));
        }

        // Fill description.
        const descTextarea = document.querySelector(
          'textarea[placeholder="请输入视频简介"]',
        ) as HTMLTextAreaElement | null;
        if (descTextarea) {
          descTextarea.focus();
          descTextarea.value = description || content || "";
          descTextarea.dispatchEvent(new Event("input", { bubbles: true }));
          descTextarea.dispatchEvent(new Event("change", { bubbles: true }));
        }

        // Fill tags.
        if (tags?.length) {
          const tagInput = (document.querySelector(
            'input[placeholder="精准标签可获得高点击率，建议8-10个，按Enter键创建"]',
          ) || document.querySelector('input[placeholder*="标签"]')) as HTMLInputElement | null;
          if (tagInput) {
            for (const tag of tags.slice(0, 10)) {
              tagInput.focus();
              tagInput.value = tag;
              tagInput.dispatchEvent(new Event("input", { bubbles: true }));
              tagInput.dispatchEvent(new Event("change", { bubbles: true }));
              await sleep(1000);
              tagInput.dispatchEvent(
                new KeyboardEvent("keydown", {
                  bubbles: true,
                  cancelable: true,
                  key: "Enter",
                  code: "Enter",
                  keyCode: 13,
                  which: 13,
                }),
              );
              await sleep(500);
            }
          }
        }

        // Upload vertical and horizontal covers. Youku uses imgUpload[0] and imgUpload[1].
        if (cover) {
          await uploadCoverImage(cover, 0);
          await sleep(2000);
          for (let attempt = 0; attempt < 10; attempt++) {
            const loadingIcons = document.querySelectorAll('span[role="img"][aria-label="loading"]');
            if (loadingIcons.length === 0) break;
            await sleep(1000);
          }
        }
        if (horizontalCover) {
          await uploadCoverImage(horizontalCover, 1);
        }

        try {
          await selectSelfDeclaration();
        } catch (error) {
          console.warn("优酷自主声明选择失败，继续发布流程:", error);
        }

        await publishIfAutoEnabled();
      } catch (error) {
        console.error("优酷视频发布失败:", error);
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
