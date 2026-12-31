import type { DynamicData, FileData, InjectorOutcome, SyncData } from "../common";

type RednoteMediaKind = "image" | "video";

type RednoteFillPlan = "fill-existing-editor" | "upload-then-fill" | "open-upload-tab-then-fill";

export async function DynamicRednote(data: SyncData): Promise<InjectorOutcome> {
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
      function reportRednoteMark(step: string, outcome: string, reasonCode?: string): void {
        try {
          const mark = (globalThis as { __mpMark?: (step: string, outcome: string, reasonCode?: string) => void })
            .__mpMark;
          if (typeof mark === "function") mark(step, outcome, reasonCode);
        } catch {
          /* Telemetry must not break publishing. */
        }
      }

      class RednoteFillError extends Error {
        readonly code: string;

        constructor(code: string, message: string, step?: string) {
          super(message);
          this.name = "RednoteFillError";
          this.code = code;
          if (code === "wait-timeout") {
            // Fall back to "injector_run" (the most neutral step in PUBLISH_PROCESS_STEP) when the caller
            // does not specify which sub-step timed out.
            reportRednoteMark(step ?? "injector_run", "timed_out", "wait_timeout");
          } else if (code === "video-upload-timeout") {
            reportRednoteMark(step ?? "media_upload", "timed_out", "upload_timeout");
          } else if (code.startsWith("missing-")) {
            const resolvedStep =
              step ??
              (code.includes("file") || code.includes("image") || code.includes("media") || code.includes("video")
                ? "media_upload"
                : code.includes("cover")
                  ? "cover_upload"
                  : code.includes("publish")
                    ? "submit"
                    : code.includes("title") || code.includes("editor")
                      ? "text_fill"
                      : "injector_run");
            reportRednoteMark(resolvedStep, "failed", "element_not_found");
          }
        }
      }

      const DEFAULT_WAIT_MS = 30000;

      const DEFAULT_EDITOR_WAIT_MS = 60000;

      function isElementVisible(element: Element): boolean {
        const html = element as HTMLElement;
        if (html.hidden) return false;
        const style = window.getComputedStyle(html);
        const opacity = Number.parseFloat(style.opacity);
        if (
          style.display === "none" ||
          style.visibility === "hidden" ||
          style.opacity === "0" ||
          (!Number.isNaN(opacity) && opacity < 0.01)
        ) {
          return false;
        }
        const rect = html.getClientRects();
        if (!(rect.length > 0 && (html.offsetWidth > 0 || html.offsetHeight > 0))) return false;
        const bounds = html.getBoundingClientRect();
        if (bounds.right <= 0 || bounds.bottom <= 0) return false;
        return true;
      }

      function elementDepth(element: Element): number {
        let depth = 0;
        let node: Element | null = element;
        while (node?.parentElement) {
          depth += 1;
          node = node.parentElement;
        }
        return depth;
      }

      function clickablePriority(element: HTMLElement): number {
        const tag = element.tagName;
        if (tag === "BUTTON") return 5;
        if (tag === "A") return 4;
        if (tag === "LABEL") return 3;
        if (element.getAttribute("role") === "tab" || element.getAttribute("role") === "button") return 3;
        if (tag === "SPAN") return 2;
        if (tag === "DIV") return 0;
        return 1;
      }

      function findClickableByText(text: string, root: ParentNode = document): HTMLElement | null {
        const candidates = Array.from(
          root.querySelectorAll('button, a, label, span, [role="button"], [role="tab"]'),
        ).filter((node) => isElementVisible(node) && isInActiveVisibleRegion(node, root)) as HTMLElement[];

        const pickBest = (matches: HTMLElement[]): HTMLElement | null => {
          if (matches.length === 0) return null;
          return matches.sort((a, b) => {
            const priority = clickablePriority(b) - clickablePriority(a);
            if (priority !== 0) return priority;
            return elementDepth(b) - elementDepth(a);
          })[0];
        };

        const exact = candidates.filter((node) => node.textContent?.trim() === text);
        const exactPick = pickBest(exact);
        if (exactPick) return exactPick;

        const partial = candidates.filter((node) => node.textContent?.includes(text));
        return pickBest(partial);
      }

      function isInActiveVisibleRegion(element: Element, root: ParentNode): boolean {
        let node: Element | null = element;
        while (node && node !== root && node !== document.documentElement) {
          const html = node as HTMLElement;
          if (html.hidden || html.getAttribute("aria-hidden") === "true" || html.hasAttribute("button-hp-installed")) {
            return false;
          }
          const style = window.getComputedStyle(html);
          const opacity = Number.parseFloat(style.opacity);
          if (style.display === "none" || style.visibility === "hidden" || (!Number.isNaN(opacity) && opacity < 0.01)) {
            return false;
          }
          node = node.parentElement;
        }
        return true;
      }

      function acceptMatchesMedia(accept: string, kind: RednoteMediaKind): boolean {
        const normalized = accept.toLowerCase().trim();
        if (!normalized) return true;
        if (kind === "video") {
          return normalized.includes("video") || /\.(mp4|mov|m4v|webm|mkv|avi)(?:,|$)/.test(normalized);
        }
        if (normalized.includes("video") && !normalized.includes("image")) return false;
        return normalized.includes("image") || /\.(png|jpe?g|webp|gif|heic|avif)(?:,|$)/.test(normalized);
      }

      function hasVisibleUploadSurface(input: HTMLInputElement): boolean {
        const label = input.id
          ? (document.querySelector(`label[for="${CSS.escape(input.id)}"]`) as HTMLElement | null)
          : null;
        if (label && isElementVisible(label)) return true;

        // Check ancestors rather than the input itself: XHS's input.upload-input has opacity:0 while its wrapper is visible.
        const container = input.parentElement?.closest(
          '[class*="upload"], [class*="Upload"], [class*="drop"], [class*="Drop"], [data-testid*="upload"]',
        );
        if (container && isElementVisible(container)) return true;

        const parent = input.parentElement;
        if (parent && isElementVisible(parent)) return true;

        return isElementVisible(input);
      }

      function findFileInputForMedia(kind: RednoteMediaKind, root: ParentNode = document): HTMLInputElement | null {
        const inputs = Array.from(root.querySelectorAll('input[type="file"]')) as HTMLInputElement[];
        const matches = inputs.filter((input) => {
          if (input.disabled || !isInActiveVisibleRegion(input.parentElement ?? input, root)) return false;
          if (!acceptMatchesMedia(input.accept ?? "", kind)) return false;
          return hasVisibleUploadSurface(input);
        });
        return (
          matches.find((input) => input.classList?.contains("upload-input")) ??
          matches.find((input) => input.accept.trim()) ??
          matches[0] ??
          null
        );
      }

      function findPrimaryUploadInput(kind: RednoteMediaKind, root: ParentNode = document): HTMLInputElement | null {
        const uploadInput = root.querySelector("input.upload-input") as HTMLInputElement | null;
        if (
          uploadInput &&
          !uploadInput.disabled &&
          isInActiveVisibleRegion(uploadInput.parentElement ?? uploadInput, root) &&
          acceptMatchesMedia(uploadInput.accept ?? "", kind)
        ) {
          return uploadInput;
        }
        const matched = findFileInputForMedia(kind, root);
        if (matched) return matched;
        const firstFile = root.querySelector('input[type="file"]') as HTMLInputElement | null;
        if (firstFile && !firstFile.disabled && acceptMatchesMedia(firstFile.accept ?? "", kind)) {
          return firstFile;
        }
        return null;
      }

      function findRednoteUploadButton(root: ParentNode = document): HTMLButtonElement | null {
        const buttons = Array.from(root.querySelectorAll<HTMLButtonElement>("button.upload-button")).filter(
          (btn) => !btn.disabled && isInActiveVisibleRegion(btn, root),
        );
        return buttons.find((btn) => !btn.classList.contains("text2image-button")) ?? buttons[0] ?? null;
      }

      function findVisibleTitleInput(root: ParentNode = document): HTMLInputElement | HTMLTextAreaElement | null {
        const placeholders = ['input[placeholder*="标题"], textarea[placeholder*="标题"]'];
        for (const selector of placeholders) {
          const match = Array.from(root.querySelectorAll(selector)).find(
            (node) => isElementVisible(node) && isInActiveVisibleRegion(node, root),
          ) as HTMLInputElement | HTMLTextAreaElement | undefined;
          if (match) return match;
        }
        const fallback = Array.from(root.querySelectorAll('input[type="text"]')).find(
          (node) => isElementVisible(node) && isInActiveVisibleRegion(node, root),
        ) as HTMLInputElement | undefined;
        return fallback ?? null;
      }

      function findVisibleContentEditor(root: ParentNode = document): HTMLElement | null {
        const editors = Array.from(root.querySelectorAll('[contenteditable="true"]')).filter(
          (node) => isElementVisible(node) && isInActiveVisibleRegion(node, root),
        ) as HTMLElement[];
        if (editors.length === 0) return null;
        return editors.sort(
          (a, b) =>
            b.getBoundingClientRect().width * b.getBoundingClientRect().height -
            a.getBoundingClientRect().width * a.getBoundingClientRect().height,
        )[0];
      }

      function isEditorSurfaceReady(root: ParentNode = document): boolean {
        return Boolean(findVisibleTitleInput(root) && findVisibleContentEditor(root));
      }

      function resolveRednoteDynamicFillPlan(root: ParentNode = document): RednoteFillPlan {
        if (isEditorSurfaceReady(root)) return "fill-existing-editor";
        if (findFileInputForMedia("image", root)) return "upload-then-fill";
        return "open-upload-tab-then-fill";
      }

      async function waitForCondition(
        predicate: () => boolean,
        timeoutMs = DEFAULT_WAIT_MS,
        intervalMs = 200,
        step?: string,
      ): Promise<void> {
        const overrideMs = (globalThis as { __mpRednoteWaitTimeoutMs?: number }).__mpRednoteWaitTimeoutMs;
        const effectiveTimeoutMs =
          typeof overrideMs === "number" && Number.isFinite(overrideMs) && overrideMs > 0
            ? Math.min(timeoutMs, overrideMs)
            : timeoutMs;
        const effectiveIntervalMs = Math.max(1, Math.min(intervalMs, effectiveTimeoutMs));
        const deadline = Date.now() + effectiveTimeoutMs;
        while (Date.now() < deadline) {
          if (predicate()) return;
          await new Promise((resolve) => setTimeout(resolve, effectiveIntervalMs));
        }
        if (predicate()) return;
        throw new RednoteFillError("wait-timeout", "Timed out waiting for creator editor state", step);
      }

      function setNativeInputValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
        const canUseNativeSetter =
          typeof HTMLInputElement !== "undefined" &&
          (element instanceof HTMLInputElement || element instanceof HTMLTextAreaElement);
        if (canUseNativeSetter) {
          const prototype =
            element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          const valueSetter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
          if (valueSetter) {
            valueSetter.call(element, value);
            element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
            element.dispatchEvent(new Event("change", { bubbles: true }));
            return;
          }
        }

        element.value = value;
        element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }

      const MEDIA_MARKER_ATTR = "data-multipost-rednote-media";

      function buildMediaMarker(file: FileData): string {
        return `${file.name}:${file.size ?? 0}`;
      }

      function setActiveMediaMarker(marker: string): void {
        document.documentElement.setAttribute(MEDIA_MARKER_ATTR, marker);
      }

      function readEditorPlainText(editor: HTMLElement): string {
        return (editor.innerText ?? editor.textContent ?? "")
          .replace(/\u00a0/g, " ")
          .replace(/\r\n/g, "\n")
          .trim();
      }

      function plainTextToProseMirrorHtml(text: string): string {
        const escapeHtml = (line: string): string =>
          line.replace(/[&<>"]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char] ?? char);
        return text
          .replace(/\r\n/g, "\n")
          .split("\n")
          .map((line) => `<p>${line ? escapeHtml(line) : "<br>"}</p>`)
          .join("");
      }

      function readEditorMultilineText(editor: HTMLElement): string {
        const paragraphs = Array.from(editor.querySelectorAll(":scope > p"));
        return paragraphs.length
          ? paragraphs
              .map((node) => (node.textContent ?? "").replace(/\u00a0/g, " "))
              .join("\n")
              .trim()
          : readEditorPlainText(editor);
      }

      function editorMatchesMultiline(editor: HTMLElement, text: string): boolean {
        const expected = text.replace(/\r\n/g, "\n").trim();
        return readEditorMultilineText(editor) === expected;
      }

      function countTextOccurrences(haystack: string, needle: string): number {
        if (!needle) return 1;
        let count = 0;
        let offset = 0;
        while (true) {
          const found = haystack.indexOf(needle, offset);
          if (found === -1) break;
          count += 1;
          offset = found + needle.length;
        }
        return count;
      }

      function verifyRednoteBodyOccursOnce(editor: HTMLElement, body: string): boolean {
        const expected = body.replace(/\r\n/g, "\n").trim();
        if (!expected) return true;
        return countTextOccurrences(readEditorMultilineText(editor), expected) === 1;
      }

      function moveCaretToEnd(editor: HTMLElement): void {
        editor.focus();
        const selection = window.getSelection();
        if (!selection) return;
        const range = document.createRange();
        range.selectNodeContents(editor);
        range.collapse(false);
        selection.removeAllRanges();
        selection.addRange(range);
      }

      async function appendRednoteTags(editor: HTMLElement, rawTags: string[]): Promise<void> {
        const normalizedTags = rawTags
          .map((raw) => raw.trim().replace(/^#+/, "").trim())
          .filter((tag) => tag.length > 0);
        const overrideMs = (globalThis as { __mpRednoteWaitTimeoutMs?: number }).__mpRednoteWaitTimeoutMs;
        const clampWait = (ms: number): number =>
          typeof overrideMs === "number" && Number.isFinite(overrideMs) && overrideMs > 0
            ? Math.min(ms, overrideMs)
            : ms;

        for (const tag of normalizedTags) {
          const fragment = ` #${tag}`;
          moveCaretToEnd(editor);
          const before = readEditorMultilineText(editor);
          let inserted = false;
          try {
            inserted = Boolean(document.execCommand?.("insertText", false, fragment));
          } catch {
            inserted = false;
          }
          const afterExec = readEditorMultilineText(editor);
          if (!inserted || afterExec === before) {
            moveCaretToEnd(editor);
            const clipboardData = new DataTransfer();
            clipboardData.setData("text/plain", fragment);
            const pasteEvent = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData });
            editor.dispatchEvent(pasteEvent);
          }
          await new Promise((resolve) => setTimeout(resolve, clampWait(800)));
          const enterInit: KeyboardEventInit = {
            key: "Enter",
            code: "Enter",
            keyCode: 13,
            which: 13,
            bubbles: true,
            cancelable: true,
          };
          editor.dispatchEvent(new KeyboardEvent("keydown", enterInit));
          editor.dispatchEvent(new KeyboardEvent("keyup", enterInit));
          await new Promise((resolve) => setTimeout(resolve, clampWait(500)));
        }

        editor.dispatchEvent(
          new KeyboardEvent("keydown", {
            bubbles: true,
            cancelable: true,
            key: "Escape",
            code: "Escape",
            keyCode: 27,
            which: 27,
          }),
        );
        await new Promise((resolve) => setTimeout(resolve, clampWait(300)));
      }

      async function pasteProseMirrorText(editor: HTMLElement, text: string): Promise<void> {
        const __mpRun = async () => {
          if (editorMatchesMultiline(editor, text)) return;
          editor.focus();
          const selection = window.getSelection();
          if (!selection) throw new RednoteFillError("editor-selection", "无法选中正文编辑器");
          const range = document.createRange();
          range.selectNodeContents(editor);
          selection.removeAllRanges();
          selection.addRange(range);
          const html = plainTextToProseMirrorHtml(text);
          const clipboardData = new DataTransfer();
          clipboardData.setData("text/plain", text);
          clipboardData.setData("text/html", html);
          const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData });
          editor.dispatchEvent(event);
          // A framework-handled paste prevents default. Do not insert a second time.
          if (!event.defaultPrevented && !editorMatchesMultiline(editor, text)) {
            document.execCommand("insertHTML", false, html);
          }
          await new Promise((resolve) => setTimeout(resolve, 200));
          if (!editorMatchesMultiline(editor, text)) {
            throw new RednoteFillError("editor-text-mismatch", "正文未能完整保留文字与换行，请核对编辑器");
          }
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("text_fill", __mpRun, "succeeded");
        return __mpRun();
      }

      async function waitForRednoteImageTilesReady(expectedCount: number, timeoutMs = 60000): Promise<void> {
        const __mpRun = async () => {
          console.info("[MultiPost:step]", "上传图片…");
          await waitForCondition(
            () => {
              const tiles = Array.from(
                document.querySelectorAll(
                  ".format-img img, .content-center-image-container img, .image-item img, .image-list img",
                ),
              ).filter(isElementVisible) as HTMLImageElement[];
              const ready = tiles.filter((img) => img.complete && img.naturalWidth > 0);
              return ready.length >= expectedCount;
            },
            timeoutMs,
            300,
            "media_upload",
          );
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("media_upload", __mpRun, "succeeded");
        return __mpRun();
      }

      async function fetchFile(fileInfo: FileData): Promise<File> {
        const response = await fetch(fileInfo.url);
        if (!response.ok) {
          throw new RednoteFillError("fetch-failed", `HTTP ${response.status} for ${fileInfo.name}`);
        }
        const blob = await response.blob();
        return new File([blob], fileInfo.name, { type: fileInfo.type || blob.type });
      }

      async function assignFilesToInput(
        input: HTMLInputElement,
        files: FileData[],
        options?: { activateUploadButton?: boolean },
      ): Promise<void> {
        if (!files.length) throw new RednoteFillError("missing-media", "没有可上传的媒体文件");
        const resolved: File[] = [];
        for (const fileInfo of files) {
          resolved.push(await fetchFile(fileInfo));
        }

        if (options?.activateUploadButton !== false) {
          const uploadButton = findRednoteUploadButton();
          if (uploadButton) {
            const hasOwnClick = Object.prototype.hasOwnProperty.call(input, "click");
            const origClick = input.click;
            const stopClick = (event: Event) => {
              event.preventDefault();
              event.stopPropagation();
            };
            const overrideMs = (globalThis as { __mpRednoteWaitTimeoutMs?: number }).__mpRednoteWaitTimeoutMs;
            const activateWaitMs =
              typeof overrideMs === "number" && Number.isFinite(overrideMs) && overrideMs > 0
                ? Math.min(3000, overrideMs)
                : 3000;
            input.click = () => {};
            input.addEventListener("click", stopClick, true);
            try {
              uploadButton.click();
              await new Promise((resolve) => setTimeout(resolve, activateWaitMs));
            } finally {
              if (hasOwnClick) {
                input.click = origClick;
              } else {
                (input as { click?: unknown }).click = undefined;
              }
              input.removeEventListener("click", stopClick, true);
            }
          }
        }

        const targetInput = input.isConnected
          ? input
          : ((document.querySelector("input.upload-input") as HTMLInputElement | null) ??
            (document.querySelector('input[type="file"]') as HTMLInputElement | null) ??
            input);

        const dataTransfer = new DataTransfer();
        for (const file of resolved) {
          dataTransfer.items.add(file);
        }

        targetInput.files = dataTransfer.files;
        if (!targetInput.files || targetInput.files.length !== resolved.length) {
          throw new RednoteFillError("no-progress", "小红书页面没有进入编辑状态，未能上传素材", "media_upload");
        }
        targetInput.dispatchEvent(new Event("change", { bubbles: true }));
        targetInput.dispatchEvent(new Event("input", { bubbles: true }));
      }

      async function openUploadTab(label: string): Promise<void> {
        const creatorTabs = Array.from(document.querySelectorAll<HTMLElement>(".creator-tab")).filter(
          (tab) => isElementVisible(tab) && isInActiveVisibleRegion(tab, document) && tab.textContent?.trim() === label,
        );
        if (creatorTabs.length > 0) {
          if (creatorTabs[0].classList.contains("active")) return;
          creatorTabs[0].click();
          return;
        }
        const uploadTab = findClickableByText(label);
        if (!uploadTab) return;
        uploadTab.click();
      }

      async function ensureImageUploadSurface(timeoutMs = DEFAULT_WAIT_MS): Promise<HTMLInputElement> {
        const existing = findFileInputForMedia("image");
        if (existing) return existing;

        // Give the micro-app a short window to mount the default target=image upload input before clicking tabs.
        await waitForCondition(
          () => Boolean(findFileInputForMedia("image")),
          Math.min(2000, timeoutMs),
          200,
          "media_upload",
        ).catch(() => undefined);
        const mounted = findFileInputForMedia("image");
        if (mounted) return mounted;

        await openUploadTab("上传图文");

        await waitForCondition(() => Boolean(findFileInputForMedia("image")), timeoutMs, 200, "media_upload");
        const fileInput = findFileInputForMedia("image");
        if (!fileInput) {
          throw new RednoteFillError("missing-file-input", "未找到图片上传控件");
        }
        return fileInput;
      }

      async function waitForEditorSurface(timeoutMs = DEFAULT_EDITOR_WAIT_MS, step = "text_fill"): Promise<void> {
        await waitForCondition(() => isEditorSurfaceReady(), timeoutMs, 200, step);
      }

      async function fillRednoteTitleAndBody(options: {
        title: string;
        content: string;
        tags?: string[];
        contentSuffix?: string;
      }): Promise<void> {
        const __mpRun = async () => {
          await waitForEditorSurface();

          const titleInput = findVisibleTitleInput();
          if (!titleInput) {
            throw new RednoteFillError("missing-title", "未找到可见的标题输入框");
          }

          const titleText = options.title.slice(0, 20);
          setNativeInputValue(titleInput, titleText);

          const editor = findVisibleContentEditor();
          if (!editor) {
            throw new RednoteFillError("missing-editor", "未找到可见的正文编辑器");
          }

          const body = `${options.content || ""}${options.contentSuffix ?? ""}`;
          await pasteProseMirrorText(editor, body);
          if (!verifyRednoteBodyOccursOnce(editor, options.content || "")) {
            throw new RednoteFillError("verify-body", "正文校验失败");
          }
          await appendRednoteTags(editor, options.tags ?? []);
          editor.blur();
          if (!verifyRednoteBodyOccursOnce(editor, options.content || "")) {
            throw new RednoteFillError("verify-body", "正文校验失败");
          }
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("text_fill", __mpRun, "succeeded");
        return __mpRun();
      }

      async function runRednoteDynamicFill(data: SyncData): Promise<void> {
        const { title, content, images, tags } = data.data as DynamicData;
        if (!images?.length) {
          throw new RednoteFillError("missing-images", "小红书图文发布需要至少一张图片");
        }
        const targetImages = images.slice(0, 18);

        const plan = resolveRednoteDynamicFillPlan();

        const marker = buildMediaMarker(targetImages[0]);
        const existingMarker = document.documentElement.getAttribute(MEDIA_MARKER_ATTR);
        if (plan === "fill-existing-editor" && existingMarker && existingMarker !== marker) {
          throw new RednoteFillError("foreign-editor", "编辑器已有其他媒体，拒绝静默复用");
        }

        let attachedMedia = false;
        let sawEditorSurface = false;

        if (plan === "fill-existing-editor") {
          attachedMedia = Boolean(existingMarker && existingMarker === marker);
          sawEditorSurface = isEditorSurfaceReady();
          if (!attachedMedia || !sawEditorSurface) {
            throw new RednoteFillError("no-progress", "小红书页面没有进入编辑状态，未能上传素材");
          }
          console.info("[MultiPost:step]", "填写标题和正文…");
          await fillRednoteTitleAndBody({ title: title || content.slice(0, 20), content, tags });
          await waitForRednotePublishReady();
          console.info("[MultiPost:step]", "检查填充结果…");
          return;
        }

        const fileInput =
          plan === "upload-then-fill"
            ? (findPrimaryUploadInput("image") ?? findFileInputForMedia("image"))
            : (findPrimaryUploadInput("image") ?? (await ensureImageUploadSurface()));
        if (!fileInput) {
          throw new RednoteFillError("missing-file-input", "未找到图片上传控件");
        }

        await assignFilesToInput(fileInput, targetImages);
        const currentFileInput = fileInput.isConnected
          ? fileInput
          : ((document.querySelector("input.upload-input") as HTMLInputElement | null) ??
            (document.querySelector('input[type="file"]') as HTMLInputElement | null) ??
            fileInput);
        attachedMedia = Boolean(currentFileInput.files && currentFileInput.files.length === targetImages.length);
        setActiveMediaMarker(marker);
        try {
          await waitForEditorSurface();
        } catch (error) {
          if (error instanceof RednoteFillError && error.code === "wait-timeout") {
            throw new RednoteFillError("no-progress", "小红书页面没有进入编辑状态，未能上传素材", "text_fill");
          }
          throw error;
        }
        sawEditorSurface = isEditorSurfaceReady();
        await waitForRednoteImageTilesReady(targetImages.length);
        console.info("[MultiPost:step]", "填写标题和正文…");
        await fillRednoteTitleAndBody({ title: title || content.slice(0, 20), content, tags });
        await waitForRednotePublishReady();
        if (!attachedMedia || !sawEditorSurface || !isEditorSurfaceReady()) {
          throw new RednoteFillError("no-progress", "小红书页面没有进入编辑状态，未能上传素材");
        }
        console.info("[MultiPost:step]", "检查填充结果…");
      }

      async function waitForRednotePublishReady(): Promise<void> {
        console.info("[MultiPost:step]", "等待封面及发布控件就绪…");
        try {
          await waitForCondition(
            () => {
              // Current creator pages encapsulate their buttons in a closed web component.
              const component = document.querySelector("xhs-publish-btn");
              if (component)
                return (
                  component.getAttribute("submit-disabled") === "false" &&
                  component.getAttribute("submit-loading") !== "true"
                );
              const button = findExactPublishButton();
              return Boolean(button && isPublishButtonEnabled(button));
            },
            DEFAULT_EDITOR_WAIT_MS,
            300,
            "submit",
          );
        } catch {
          throw new RednoteFillError("publish-not-ready", "发布控件仍不可用，请检查封面、媒体处理状态和页面提示");
        }
      }

      function findExactPublishButton(): HTMLButtonElement | null {
        return (
          (Array.from(document.querySelectorAll("button")).find((button) => {
            if (!isElementVisible(button)) return false;
            return button.textContent?.trim() === "发布";
          }) as HTMLButtonElement | undefined) ?? null
        );
      }

      function isPublishButtonEnabled(button: HTMLButtonElement): boolean {
        if (button.disabled) return false;
        if (button.getAttribute("aria-disabled") === "true") return false;
        return true;
      }

      async function clickRednotePublishIfEnabled(isAutoPublish: boolean): Promise<void> {
        const __mpRun = async () => {
          if (!isAutoPublish) return;

          if (document.querySelector("xhs-publish-btn") && !findExactPublishButton()) {
            throw new RednoteFillError(
              "manual-publish-required",
              "内容已填好，小红书当前发布控件需在页面手动点击；完成后可在 MultiPost 核对结果",
            );
          }

          await waitForCondition(
            () => {
              const button = findExactPublishButton();
              return Boolean(button && isPublishButtonEnabled(button));
            },
            DEFAULT_EDITOR_WAIT_MS,
            1000,
            "submit",
          );

          const publishButton = findExactPublishButton();
          if (!publishButton || !isPublishButtonEnabled(publishButton)) {
            throw new RednoteFillError("publish-disabled", "发布按钮仍不可用");
          }

          publishButton.click();
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("submit", __mpRun, "unknown");
        return __mpRun();
      }

      await runRednoteDynamicFill(data);
      await clickRednotePublishIfEnabled(data.isAutoPublish === true);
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
