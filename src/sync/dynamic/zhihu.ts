import type { DynamicData, FileData, InjectorOutcome, SyncData } from "../common";

export async function DynamicZhihu(data: SyncData): Promise<InjectorOutcome> {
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
      class ZhihuFillError extends Error {
        constructor(message: string) {
          super(message);
          this.name = "ZhihuFillError";
        }
      }

      const { title, content, images, tags } = data.data as DynamicData;

      function isVisibleElement(element: Element): boolean {
        if (!(element instanceof HTMLElement)) return false;
        if (element.getClientRects().length === 0) return false;
        const style = window.getComputedStyle(element);
        return style.visibility !== "hidden" && style.display !== "none" && style.pointerEvents !== "none";
      }

      function isEnabledButton(element: Element): element is HTMLButtonElement {
        return (
          element instanceof HTMLButtonElement &&
          isVisibleElement(element) &&
          !element.disabled &&
          element.getAttribute("aria-disabled") !== "true"
        );
      }

      function waitForElement(selector: string, root: ParentNode = document, timeout = 10000): Promise<Element> {
        return new Promise((resolve, reject) => {
          const existing = root.querySelector(selector);
          if (existing) {
            resolve(existing);
            return;
          }
          const observer = new MutationObserver(() => {
            const found = root.querySelector(selector);
            if (found) {
              observer.disconnect();
              resolve(found);
            }
          });
          observer.observe(document.body, { childList: true, subtree: true });
          setTimeout(() => {
            observer.disconnect();
            reject(new ZhihuFillError(`Element with selector "${selector}" not found within ${timeout}ms`));
          }, timeout);
        });
      }

      function findComposerRoot(): HTMLElement | null {
        const form = document.querySelector<HTMLElement>(".WritePinV2-Form");
        if (form && isVisibleElement(form)) return form;
        const titleInput = document.querySelector('textarea[name="title"]') as HTMLTextAreaElement | null;
        if (!titleInput) return null;
        let root: HTMLElement | null = titleInput.parentElement;
        while (root && root !== document.body) {
          if (root.querySelector('div[data-contents="true"], [contenteditable="true"]')) return root;
          root = root.parentElement;
        }
        return null;
      }

      function findComposerEditor(root: ParentNode): HTMLElement | null {
        return (
          root.querySelector<HTMLElement>('div[data-contents="true"]') ??
          root.querySelector<HTMLElement>('[contenteditable="true"]')
        );
      }

      function findComposerImages(root: ParentNode): HTMLImageElement[] {
        return Array.from(root.querySelectorAll<HTMLImageElement>("img")).filter(
          (img) => img.getClientRects().length > 0 && /(?:pic-private\.zhihu\.com|zhimg\.com)/.test(img.src),
        );
      }

      async function pasteDraftText(editor: HTMLElement, text: string): Promise<void> {
        const focusTarget = editor.closest<HTMLElement>('[contenteditable="true"]') ?? editor;
        focusTarget.focus();
        const selection = window.getSelection();
        const range = document.createRange();
        range.selectNodeContents(editor);
        selection?.removeAllRanges();
        selection?.addRange(range);
        const pasteEvent = new ClipboardEvent("paste", {
          bubbles: true,
          cancelable: true,
          clipboardData: new DataTransfer(),
        });
        pasteEvent.clipboardData?.setData("text/plain", text);
        editor.dispatchEvent(pasteEvent);
        await new Promise((resolve) => setTimeout(resolve, 200));
        const normalize = (value: string): string => value.replace(/\u200b|\u200c|\u200d|\ufeff/gu, "").trim();
        if (normalize(editor.innerText) !== normalize(text)) {
          const fallbackSelection = window.getSelection();
          const fallbackRange = document.createRange();
          fallbackRange.selectNodeContents(editor);
          fallbackSelection?.removeAllRanges();
          fallbackSelection?.addRange(fallbackRange);
          if (!document.execCommand("insertText", false, text)) {
            throw new ZhihuFillError("知乎正文输入未完成，请重试");
          }
          await new Promise((resolve) => setTimeout(resolve, 200));
        }
      }

      async function fetchImageFile(image: FileData): Promise<File> {
        const response = await fetch(image.url);
        if (!response.ok) {
          throw new ZhihuFillError(`HTTP ${response.status} for ${image.name}`);
        }
        const arrayBuffer = await response.arrayBuffer();
        return new File([arrayBuffer], image.name, { type: image.type });
      }

      async function waitForComposerImagesReady(
        root: ParentNode,
        expectedCount: number,
        timeoutMs = 60000,
      ): Promise<void> {
        console.info("[MultiPost:step]", "上传图片…");
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          const imagesInComposer = findComposerImages(root);
          const ready = imagesInComposer.filter(
            (img) => img.complete && img.naturalWidth > 0 && !img.src.startsWith("blob:"),
          );
          if (new Set(ready.map((img) => img.src)).size === expectedCount) return;
          await new Promise((resolve) => setTimeout(resolve, 300));
        }
        throw new ZhihuFillError("图片已插入，但预览未能加载完成，请检查知乎图片网络后重试");
      }

      function findHomeCreateEntry(): HTMLButtonElement | null {
        const buttons = Array.from(document.querySelectorAll("button"));
        const byAria = buttons.find(
          (el) => isEnabledButton(el) && el.getAttribute("aria-label") === "创作" && !el.closest(".WritePinV2-Form"),
        );
        if (byAria) return byAria;
        return (
          buttons.find(
            (el) =>
              isEnabledButton(el) &&
              !el.closest(".WritePinV2-Form") &&
              (el.textContent?.includes("写想法") || el.textContent?.includes("发想法")),
          ) ?? null
        );
      }

      function findIdeaMenuEntry(): HTMLButtonElement | null {
        return (
          Array.from(document.querySelectorAll("button")).find(
            (el) =>
              isEnabledButton(el) &&
              !el.closest(".WritePinV2-Form") &&
              (el.textContent?.trim() === "发想法" || el.textContent?.trim() === "写想法"),
          ) ?? null
        );
      }

      async function waitForComposerSurface(timeoutMs = 12000): Promise<void> {
        const deadline = Date.now() + timeoutMs;
        while (Date.now() < deadline) {
          if (findComposerRoot()) return;
          const title = document.querySelector('textarea[name="title"], textarea[placeholder*="标题"]');
          if (title && isVisibleElement(title)) return;
          await new Promise((resolve) => setTimeout(resolve, 120));
        }
        throw new ZhihuFillError("未能打开知乎想法编辑器，请确认已登录并重试");
      }

      async function openComposerFromHome(): Promise<void> {
        const deadline = Date.now() + 20000;
        while (Date.now() < deadline) {
          if (findComposerRoot()) return;
          const createButton = findHomeCreateEntry();
          if (!createButton) {
            await new Promise((resolve) => setTimeout(resolve, 200));
            continue;
          }
          createButton.click();
          await new Promise((resolve) => setTimeout(resolve, 250));
          if (findComposerRoot()) return;
          const ideaButton = findIdeaMenuEntry();
          if (ideaButton) {
            ideaButton.click();
            await new Promise((resolve) => setTimeout(resolve, 250));
          }
          try {
            await waitForComposerSurface(4000);
            return;
          } catch {
            // SSR shell or stale menu: retry after hydration settles.
          }
        }
        throw new ZhihuFillError("未找到“写想法”入口，请先登录知乎");
      }

      try {
        await waitForElement("input");
        let composerRoot = findComposerRoot();
        if (!composerRoot) {
          await openComposerFromHome();
          composerRoot = findComposerRoot();
        }
        await waitForElement('textarea[name="title"], textarea[placeholder*="标题"]');

        if (!composerRoot) {
          throw new ZhihuFillError("未找到知乎想法编辑器容器");
        }

        await waitForElement('textarea[name="title"], textarea[placeholder*="标题"]', composerRoot);
        const titleInput = (composerRoot.querySelector('textarea[name="title"]') ||
          composerRoot.querySelector('textarea[placeholder*="标题"]')) as HTMLTextAreaElement | null;
        if (!titleInput) {
          throw new ZhihuFillError("未找到标题输入框");
        }
        Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(titleInput, title);
        titleInput.dispatchEvent(new Event("input", { bubbles: true }));
        titleInput.dispatchEvent(new Event("change", { bubbles: true }));

        const editorElement = findComposerEditor(composerRoot);
        if (!editorElement) {
          throw new ZhihuFillError("未找到正文编辑器");
        }

        console.info("[MultiPost:step]", "填写标题和正文…");
        const tagSuffix = tags?.length ? ` ${tags.map((t) => `#${t}#`).join(" ")}` : "";
        await pasteDraftText(editorElement, `${content || ""}${tagSuffix}`);

        if (images?.length > 18) throw new ZhihuFillError("知乎想法最多支持18张图片，请减少图片后重试");
        if (images?.length) {
          const marker = JSON.stringify(images.map((image) => [image.name, image.size, image.url]));
          if (findComposerImages(composerRoot).length > 0) {
            if (composerRoot.dataset.multipostImages !== marker) {
              throw new ZhihuFillError("知乎编辑器已有图片，请核对或清除后再填充，避免重复添加");
            }
          } else {
            // Pin attachments use a separate upload dialog; Draft.js file paste is ignored.
            const composerShell = composerRoot.closest(".WriteArea") || composerRoot.closest('.Modal, [role="dialog"]');
            const imageButton = composerShell?.querySelector("svg.ZDI--Image24")?.closest("button");
            if (!imageButton) throw new ZhihuFillError("未找到知乎图片上传入口");
            imageButton.click();
            const imageInput = await waitForElement('input[type="file"][accept="image/*"]');
            if (!(imageInput instanceof HTMLInputElement)) throw new ZhihuFillError("图片上传控件不可用");
            const transfer = new DataTransfer();
            for (const image of images) transfer.items.add(await fetchImageFile(image));
            imageInput.files = transfer.files;
            imageInput.dispatchEvent(new Event("change", { bubbles: true }));
            console.info("[MultiPost:step]", "上传图片…");
            const deadline = Date.now() + 60000;
            let inserted = false;
            while (Date.now() < deadline) {
              const insertButton = Array.from(document.querySelectorAll("button")).find(
                (button) => button.textContent?.trim() === "插入图片" && !button.disabled,
              );
              const previews = Array.from(document.querySelectorAll<HTMLImageElement>('img[scene="pin_draft"]'));
              const ready = new Set(
                previews.filter((img) => img.complete && img.naturalWidth > 0).map((img) => img.src),
              );
              const uploadPanelText =
                document.querySelector('input[type="file"][accept="image/*"]')?.parentElement?.parentElement
                  ?.textContent ?? "";
              if (/上传失败|上传错误/.test(uploadPanelText))
                throw new ZhihuFillError("知乎已报告图片上传失败，请检查网络或平台提示后重试；未点击插入");
              const uploaded = uploadPanelText.match(/已上传\s*(\d+)\s*张图片/);
              if (insertButton && ready.size === images.length && Number(uploaded?.[1]) === images.length) {
                insertButton.click();
                inserted = true;
                composerRoot.dataset.multipostImages = marker;
                break;
              }
              await new Promise((resolve) => setTimeout(resolve, 300));
            }
            if (!inserted) throw new ZhihuFillError("知乎图片上传未完成，请检查上传面板后重试");
          }
          await waitForComposerImagesReady(composerRoot, images.length);
        }

        console.info("[MultiPost:step]", "检查填充结果…");
        const liveComposerRoot = findComposerRoot();
        if (!liveComposerRoot) {
          throw new ZhihuFillError("知乎编辑器在填充后发生变化，请重试");
        }
        const liveEditor = findComposerEditor(liveComposerRoot);
        const liveTitleInput =
          liveComposerRoot.querySelector<HTMLTextAreaElement>('textarea[name="title"]') ??
          liveComposerRoot.querySelector<HTMLTextAreaElement>('textarea[placeholder*="标题"]');
        if (!liveEditor || !liveTitleInput) {
          throw new ZhihuFillError("知乎编辑器在填充后发生变化，请重试");
        }
        const bodyText = liveEditor.innerText.replace(/\u00a0/g, " ").trim();
        if (bodyText !== `${content || ""}${tagSuffix}`.trim() || liveTitleInput.value !== (title || "")) {
          throw new ZhihuFillError("正文校验失败");
        }

        if (data.isAutoPublish === true) {
          const sendButton = Array.from(document.querySelectorAll("button")).find(
            (el) => el.textContent?.trim() === "发布" && !el.disabled && el.getClientRects().length > 0,
          );
          if (!sendButton) {
            throw new ZhihuFillError('未找到"发布"按钮');
          }
          sendButton.dispatchEvent(new Event("click", { bubbles: true }));
        }
      } catch (error) {
        if (error instanceof ZhihuFillError) {
          console.error(error.message);
          throw error;
        }
        console.error("填入知乎内容或上传图片时出错:", error);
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
