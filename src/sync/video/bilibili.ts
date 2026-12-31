import type { FileData, InjectorOutcome, SyncData, VideoData } from "../common";

export async function VideoBilibili(data: SyncData): Promise<InjectorOutcome> {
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

      class BilibiliVideoFillError extends Error {
        constructor(message: string) {
          super(message);
          this.name = "BilibiliVideoFillError";
        }
      }

      function waitForElement(selector: string, timeout = 10000, optional = false): Promise<Element> {
        return new Promise((resolve, reject) => {
          let settled = false;
          let timer: ReturnType<typeof setTimeout> | undefined;
          const element = document.querySelector(selector);
          if (element) {
            settled = true;
            resolve(element);
            return;
          }
          const finish = (found: Element) => {
            if (settled) return;
            settled = true;
            if (timer !== undefined) clearTimeout(timer);
            observer.disconnect();
            resolve(found);
          };
          const observer = new MutationObserver(() => {
            const element = document.querySelector(selector);
            if (element) {
              finish(element);
            }
          });
          observer.observe(document.body, { childList: true, subtree: true });
          timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            observer.disconnect();
            if (!optional) {
              const step = selector.includes("file")
                ? "media_upload"
                : /input|textarea|editor|contenteditable/i.test(selector)
                  ? "text_fill"
                  : "page_open";
              report(step, "failed", "element_not_found");
            }
            reject(new BilibiliVideoFillError(`元素 "${selector}" 在 ${timeout}ms 内未出现`));
          }, timeout);
        });
      }

      async function waitForElementOptional(selector: string, timeout = 10000): Promise<Element | null> {
        return waitForElement(selector, timeout, true).catch(() => null);
      }

      const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

      function isLikelyVisible(node: Element): boolean {
        const el = node as HTMLElement;
        const style = window.getComputedStyle(el);
        if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
        const rect = el.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0;
      }

      function isElementAndAncestorsVisible(node: Element): boolean {
        if (!isLikelyVisible(node)) return false;
        let cur: Element | null = node.parentElement;
        while (cur && cur !== document.documentElement) {
          const html = cur as HTMLElement;
          if (html.hidden || html.getAttribute?.("aria-hidden") === "true") return false;
          const style = window.getComputedStyle(html);
          if (style.display === "none" || style.visibility === "hidden" || style.opacity === "0") return false;
          cur = cur.parentElement;
        }
        return true;
      }

      function hasVisibleDraftRestorePrompt(): boolean {
        const candidates = document.querySelectorAll("div, p, span, section, [role='dialog'], .bcc-dialog, .bcc-modal");
        for (const el of candidates) {
          const text = el.textContent ?? "";
          if (!text.includes("未提交的视频")) continue;
          // Only test the innermost matching element(s) so a visible wrapper around a hidden modal does not trigger.
          const children = Array.from((el as HTMLElement).children ?? []);
          if (children.some((child) => (child.textContent ?? "").includes("未提交的视频"))) continue;
          if (isElementAndAncestorsVisible(el)) return true;
        }
        return false;
      }

      function detectBlockingAuthDialog(): string | null {
        if (Array.from(document.querySelectorAll("input.sms-cell")).some(isLikelyVisible)) {
          return "请在B站完成短信验证，再重试上传";
        }
        const roots = document.querySelectorAll('[role="dialog"], .bcc-dialog, .bcc-modal, .modal-wrap, .dialog-wrap');
        for (const root of roots) {
          if (!isLikelyVisible(root)) continue;
          const text = root.textContent ?? "";
          if (text.includes("请完成短信验证") || (text.includes("短信验证") && text.includes("验证码"))) {
            return "请在B站完成短信验证，再重试上传";
          }
          if (text.includes("扫码验证") || text.includes("扫描二维码")) {
            return "请在B站完成扫码验证，再重试上传";
          }
          if (text.includes("风险验证") || text.includes("安全验证")) {
            return "请在B站完成风险验证，再重试上传";
          }
        }
        return null;
      }

      function scanUploadProgressPercent(): number | null {
        const text = document.body.innerText;
        const match = text.match(/(?:上传|进度)[^\d]*(\d{1,3})\s*%/);
        if (match) return Number.parseInt(match[1], 10);
        const progressEl = document.querySelector("[class*='progress'], [class*='upload']") as HTMLElement | null;
        const local = progressEl?.textContent?.match(/(\d{1,3})\s*%/);
        return local ? Number.parseInt(local[1], 10) : null;
      }

      function detectExplicitUploadFailure(): string | null {
        const text = document.body.innerText;
        if (/上传失败|文件上传失败|视频上传失败|格式不支持|大小超过/.test(text)) {
          return "B站视频上传失败，请检查文件格式与大小后重试";
        }
        return null;
      }

      function hasRealUploadProgress(): boolean {
        const text = document.body.innerText ?? "";
        if (text.includes("上传完成")) return true;
        const complete = Array.from(document.querySelectorAll("span, div")).some(
          (el) => isLikelyVisible(el) && el.textContent?.trim() === "上传完成",
        );
        if (complete) return true;
        const bytesMatch = text.match(
          /已经上传[：:]\s*(\d+(?:\.\d+)?)\s*(?:KB|MB|GB|B)?\s*\/\s*(\d+(?:\.\d+)?)\s*(?:KB|MB|GB|B)?/i,
        );
        if (bytesMatch) {
          const uploaded = Number.parseFloat(bytesMatch[1]);
          const total = Number.parseFloat(bytesMatch[2]);
          if (Number.isFinite(uploaded) && Number.isFinite(total) && uploaded > 0 && total > 0) {
            return true;
          }
        }
        return false;
      }

      async function waitForVideoUploadCompletion(timeoutMs = 180000): Promise<void> {
        const __mpRun = async () => {
          const startOverride = (globalThis as { __mpBiliStartTimeoutMs?: number }).__mpBiliStartTimeoutMs;
          const startTimeoutMs =
            typeof startOverride === "number" && Number.isFinite(startOverride) && startOverride > 0
              ? Math.min(60000, startOverride)
              : 60000;
          return new Promise<void>((resolve, reject) => {
            let lastLoggedPercent = -1;
            let sawRealProgress = false;
            let settled = false;
            const startedAt = Date.now();
            const finishResolve = () => {
              if (settled) return;
              settled = true;
              cleanup();
              resolve();
            };
            const finishReject = (err: Error) => {
              if (settled) return;
              settled = true;
              cleanup();
              reject(err);
            };
            const tick = () => {
              if (settled) return;
              const auth = detectBlockingAuthDialog();
              if (auth) {
                finishReject(new BilibiliVideoFillError(auth));
                return;
              }
              const failure = detectExplicitUploadFailure();
              if (failure) {
                finishReject(new BilibiliVideoFillError(failure));
                return;
              }
              const complete =
                (document.body.innerText ?? "").includes("上传完成") ||
                Array.from(document.querySelectorAll("span, div")).some(
                  (el) => isLikelyVisible(el) && el.textContent?.trim() === "上传完成",
                );
              if (complete) {
                finishResolve();
                return;
              }
              if (!sawRealProgress && hasRealUploadProgress()) {
                sawRealProgress = true;
              }
              if (!sawRealProgress && Date.now() - startedAt >= startTimeoutMs) {
                finishReject(new BilibiliVideoFillError("B站没有开始上传视频，请刷新页面后重试"));
                return;
              }
              const percent = scanUploadProgressPercent();
              if (percent !== null && percent !== lastLoggedPercent) {
                lastLoggedPercent = percent;
                console.info("[MultiPost:step]", "等待视频处理…");
              }
            };

            const interval = setInterval(tick, 1000);
            const startTimeout = setTimeout(() => {
              if (!sawRealProgress && !hasRealUploadProgress()) {
                finishReject(new BilibiliVideoFillError("B站没有开始上传视频，请刷新页面后重试"));
              }
            }, startTimeoutMs);
            const timeout = setTimeout(() => {
              const pct = scanUploadProgressPercent();
              const suffix = pct !== null ? `（当前约 ${pct}%）` : "（长时间无进度）";
              finishReject(new BilibiliVideoFillError(`视频上传超时${suffix}`));
            }, timeoutMs);

            function cleanup() {
              clearInterval(interval);
              clearTimeout(startTimeout);
              clearTimeout(timeout);
            }

            tick();
          });
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("media_upload", __mpRun, "succeeded");
        return __mpRun();
      }

      function setNativeInputValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
        const prototype =
          element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const valueSetter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
        if (valueSetter) {
          valueSetter.call(element, value);
        } else {
          element.value = value;
        }
        element.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }

      async function fillQuillPlainText(editor: HTMLDivElement, text: string): Promise<void> {
        const __mpRun = async () => {
          const expected = text.replace(/\r\n/g, "\n").trim();
          const readText = () =>
            Array.from(editor.querySelectorAll(":scope > p"), (p) => p.textContent ?? "")
              .join("\n")
              .trim() || editor.innerText.replace(/\u00a0/g, " ").trim();
          if (readText() === expected) return;
          editor.focus();
          const selection = window.getSelection();
          if (selection) {
            const range = document.createRange();
            range.selectNodeContents(editor);
            selection.removeAllRanges();
            selection.addRange(range);
          }
          const clipboardData = new DataTransfer();
          clipboardData.setData("text/plain", text);
          const pasteEvent = new ClipboardEvent("paste", { bubbles: true, cancelable: true, clipboardData });
          editor.dispatchEvent(pasteEvent);
          if (!pasteEvent.defaultPrevented && readText() !== expected) {
            document.execCommand("insertText", false, text);
          }
          editor.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertFromPaste" }));
          await sleep(300);
          if (readText() !== expected) {
            throw new BilibiliVideoFillError("简介未能写入编辑器，请手动核对");
          }
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("text_fill", __mpRun, "succeeded");
        return __mpRun();
      }

      function findCoverEntry(): { element: HTMLElement; isFallbackEntry: boolean } | null {
        const existingEntry = document.querySelector("div.cover-main-img > div.img") as HTMLElement | null;
        if (existingEntry) return { element: existingEntry, isFallbackEntry: false };
        const coverMain = document.querySelector("div.cover-main") as HTMLElement | null;
        const slot = coverMain?.querySelector<HTMLElement>(".cover-empty, .cover-img");
        if (slot) return { element: slot, isFallbackEntry: true };
        const spans = Array.from(coverMain?.querySelectorAll<HTMLElement>("span") ?? []);
        // Prefer the known labels; Bilibili has since shortened the entry to a bare "封面" label.
        const fallbackEntry =
          spans.find((span) =>
            ["添加封面", "更换封面", "封面设置"].some((label) => span.textContent?.includes(label)),
          ) ?? spans.find((span) => span.textContent?.includes("封面"));
        if (fallbackEntry) return { element: fallbackEntry, isFallbackEntry: true };
        return null;
      }

      function findDoneButton(): HTMLElement | null {
        const footerButton = Array.from(
          document.querySelectorAll<HTMLElement>("div.cover-select-footer-pick button"),
        ).find((btn) => btn.textContent?.trim() === "完成");
        if (footerButton) return footerButton;
        return (
          Array.from(document.querySelectorAll<HTMLElement>("div.submit")).find(
            (button) => button.textContent?.trim() === "完成",
          ) ?? null
        );
      }

      function applyOriginalDeclaration(isOriginal: boolean): boolean {
        // Reference (aibeike) selector first: span.check-radio-v2-name ("自制" / "转载").
        const radioLabels = isOriginal ? ["自制"] : ["转载", "非自制"];
        const originalRadio = Array.from(document.querySelectorAll<HTMLElement>("span.check-radio-v2-name")).find(
          (span) =>
            radioLabels.some((label) => span.textContent?.trim() === label || span.textContent?.includes(label)),
        );
        if (originalRadio) {
          originalRadio.click();
          return true;
        }
        // Fallback: legacy MultiPost checkbox selector.
        const originalCheckbox = document.querySelector(
          "div.original-input-wrp input[type='checkbox']",
        ) as HTMLInputElement | null;
        if (originalCheckbox) {
          if (isOriginal !== originalCheckbox.checked) originalCheckbox.click();
          return true;
        }
        return false;
      }

      async function coverImage(asset: FileData, ratio: string): Promise<File> {
        const response = await fetch(asset.url);
        if (!response.ok) throw new BilibiliVideoFillError(`${ratio} 封面下载失败 HTTP ${response.status}`);
        const blob = await response.blob();
        const type = blob.type && blob.type !== "application/octet-stream" ? blob.type : asset.type || "";
        if (!blob.size || !type.startsWith("image/")) {
          throw new BilibiliVideoFillError(`${ratio} 封面为空或返回了非图片内容，请重新选择图片`);
        }
        return new File([blob], asset.name, { type });
      }

      async function coverInput(ratio: "4:3" | "16:9"): Promise<HTMLInputElement> {
        const className = ratio === "4:3" ? "ratio_4_3" : "ratio_16_9";
        let requestedReplacement = false;
        for (let attempt = 0; attempt < 20; attempt++) {
          const panels = Array.from(
            document.querySelectorAll<HTMLElement>(
              `.cover-editor-panel-canvas-empty.${className}, .cover-editor-panel-canvas.${className}, .cover-slot-item`,
            ),
          ).filter(
            (el) =>
              isElementAndAncestorsVisible(el) &&
              (el.classList.contains(className) || el.textContent?.trim().startsWith(ratio)),
          );
          if (panels.length === 1) {
            const panel = panels[0];
            const inputs = panel.querySelectorAll<HTMLInputElement>("input[type='file']");
            if (inputs.length === 1 && !inputs[0].disabled) return inputs[0];
            if (!requestedReplacement && !inputs.length) {
              const replace = Array.from(panel.querySelectorAll<HTMLElement>("button, span, a")).find(
                (el) => isLikelyVisible(el) && /^(更换封面|更换图片|重新上传|替换封面)$/.test(el.innerText.trim()),
              );
              if (replace) {
                requestedReplacement = true;
                replace.click();
              }
            }
          }
          await sleep(150);
        }
        throw new BilibiliVideoFillError(`无法定位 B 站 ${ratio} 封面，请在弹窗内手动核对两张图片`);
      }

      async function attachCover(input: HTMLInputElement, file: File): Promise<void> {
        const transfer = new DataTransfer();
        transfer.items.add(file);
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        input.dispatchEvent(new Event("input", { bubbles: true }));
        await sleep(3000);
      }

      // The current editor routes one file input to whichever canvas is active.
      async function uploadToCanvas(editor: HTMLElement, ratio: "4_3" | "16_9", file: File): Promise<string> {
        const canvas = () => editor.querySelector<HTMLCanvasElement>(`.editor_${ratio} canvas.lower-canvas`);
        const panel = () => editor.querySelector<HTMLElement>(`.editor_${ratio}`)?.parentElement;
        const label = ratio.replace("_", ":");
        if (!panel()?.classList.contains("active")) {
          panel()?.querySelector<HTMLElement>(".cover-editor-panel-canvas-title .text")?.click();
        }
        const active = () => panel()?.classList.contains("active");
        const checkbox = () => panel()?.querySelector<HTMLInputElement>(".sync input[type='checkbox']");
        for (let i = 0; i < 20 && (!active() || !checkbox()); i++) await sleep(100);
        if (active() && checkbox()?.checked) {
          checkbox()?.click();
          await sleep(150);
        }
        const inputs = editor.querySelectorAll<HTMLInputElement>(
          ".cover-editor-panel-select .cover-upload input[type='file']",
        );
        if (!active() || checkbox()?.checked !== false || inputs.length !== 1 || inputs[0].disabled) {
          throw new BilibiliVideoFillError(`无法单独设置 ${label} 封面，请关闭双比例同步改动后重试`);
        }

        const before = canvas()?.toDataURL();
        await attachCover(inputs[0], file);
        for (let i = 0; i < 20; i++) {
          if (!active() || checkbox()?.checked !== false || syncPrompt()) break;
          const current = canvas()?.toDataURL();
          if (current && current !== before) return current;
          await sleep(200);
        }
        throw new BilibiliVideoFillError(`无法确认 ${label} 封面已更新，请手动核对两张封面`);
      }

      function currentCoverPreview(): string {
        const main = document.querySelector<HTMLElement>(".cover-main");
        const image = main?.querySelector<HTMLElement>(".cover-img, .cover-main-img > .img");
        if (!image || main?.querySelector(".cover-empty")) return "";
        const background = getComputedStyle(image).backgroundImage;
        return background === "none" ? "" : background;
      }

      function syncPrompt(): HTMLElement | undefined {
        return Array.from(
          document.querySelectorAll<HTMLElement>(".videoup-confirm-modal button, .videoup-confirm-modal .bcc-button"),
        ).find((btn) => isLikelyVisible(btn) && btn.textContent?.trim() === "确认同步");
      }

      async function uploadCover(wide: File, standard?: File): Promise<void> {
        const __mpRun = async () => {
          console.info("[MultiPost:step]", "上传封面…");
          await waitForElementOptional("div.cover-main-img > div.img, div.cover-main");
          const coverEntry = findCoverEntry();
          if (!coverEntry) {
            report("cover_upload", "failed", "execution_failed");
            throw new BilibiliVideoFillError("未找到封面上传入口");
          }

          const previous = currentCoverPreview();
          coverEntry.element.click();
          await sleep(coverEntry.isFallbackEntry ? 1500 : 1000);

          const tabContainer = document.querySelector("div.cover-select-header-tab");
          if (tabContainer) {
            const tabs = Array.from(tabContainer.children) as HTMLElement[];
            const uploadTab = tabs.find((el) => el.textContent?.includes("上传封面")) ?? tabs[1];
            if (!uploadTab) throw new BilibiliVideoFillError("未找到上传封面 tab");
            uploadTab.click();
            await sleep(1000);
          }

          const editor = document.querySelector<HTMLElement>(".cover-editor-panel");
          if (standard && editor?.querySelector(".cover-editor-panel-canvas .cover-editor-panel-canvas-image")) {
            const savedStandard = await uploadToCanvas(editor, "4_3", standard);
            await uploadToCanvas(editor, "16_9", wide);
            if (
              editor.querySelector<HTMLCanvasElement>(".editor_4_3 canvas.lower-canvas")?.toDataURL() !== savedStandard
            ) {
              throw new BilibiliVideoFillError("4:3 封面在上传 16:9 图片后发生变化，请手动核对");
            }
          } else if (standard) {
            const first = await coverInput("4:3");
            await attachCover(first, standard);
            // The first upload can replace the entire sibling panel.
            const second = await coverInput("16:9");
            if (first === second) throw new BilibiliVideoFillError("两个比例共用了同一上传控件，请手动检查封面");
            await attachCover(second, wide);
          } else {
            const primary = document.querySelector<HTMLInputElement>(
              "div.bcc-upload-wrapper > input[type='file'][accept='image/png, image/jpeg']",
            );
            if (!primary) throw new BilibiliVideoFillError("未找到封面上传文件输入框");
            await attachCover(primary, wide);
            const emptyWide = document.querySelector<HTMLInputElement>(
              ".cover-editor-panel-canvas-empty.ratio_16_9 input[type='file']",
            );
            if (emptyWide && emptyWide !== primary) await attachCover(emptyWide, wide);
          }

          const doneButton = findDoneButton();
          if (!doneButton) throw new BilibiliVideoFillError('封面上传后未找到"完成"按钮');
          doneButton.click();
          console.info("[MultiPost:step]", "保存封面…");
          let syncedDualRatio = false;
          let savedSince = 0;
          let lastPreview = "";
          const deadline = Date.now() + 15000;
          while (Date.now() < deadline) {
            if (!syncedDualRatio) {
              const confirmSyncBtn = syncPrompt();
              if (confirmSyncBtn) {
                if (standard) {
                  throw new BilibiliVideoFillError("B站要求确认同步，请手动核对两张封面，避免其中一张被覆盖");
                }
                syncedDualRatio = true;
                confirmSyncBtn.click();
                await sleep(1000);
                const currentDone = findDoneButton();
                if (currentDone && currentDone.getClientRects().length > 0) {
                  currentDone.click();
                }
              }
            }
            const preview = currentCoverPreview();
            const currentDone = findDoneButton();
            if (preview && !currentDone?.getClientRects().length) {
              if (!standard) return;
              // The old preview can outlive the editor while the sync prompt is mounting.
              if (preview !== previous && preview === lastPreview && savedSince && Date.now() - savedSince >= 900)
                return;
              if (preview !== lastPreview || !savedSince) savedSince = Date.now();
            } else {
              savedSince = 0;
            }
            lastPreview = preview;
            await sleep(150);
          }
          throw new BilibiliVideoFillError("封面保存超时，请检查B站页面后重试");
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
        return __mpRun();
      }

      async function applyTags(requestedTags: string[]): Promise<void> {
        const normalizedTags = requestedTags
          .map((raw) => raw.trim().replace(/^#+/, "").trim())
          .filter((tag) => tag.length > 0);
        if (normalizedTags.length > 10) throw new BilibiliVideoFillError("B站最多支持10个标签，请减少后重试");
        for (let attempt = 0; attempt < 20; attempt += 1) {
          const tag = document.querySelector("div.tag-pre-wrp > div.label-item-v2-container");
          if (!tag) break;
          const previousCount = document.querySelectorAll("div.tag-pre-wrp > div.label-item-v2-container").length;
          const closeButton = tag.querySelector(".label-item-v2-close, svg.close");
          if (!closeButton) throw new BilibiliVideoFillError("旧标签无法移除，请在B站清除旧标签后重试");
          closeButton?.dispatchEvent(new MouseEvent("click", { bubbles: true }));
          await sleep(300);
          if (document.querySelectorAll("div.tag-pre-wrp > div.label-item-v2-container").length >= previousCount) {
            throw new BilibiliVideoFillError("旧标签未能移除，请在B站清除旧标签后重试");
          }
        }
        if (normalizedTags.length === 0) return;
        const tagInput = document.querySelector(
          'input[placeholder="按回车键Enter创建标签"]',
        ) as HTMLInputElement | null;
        if (!tagInput) throw new BilibiliVideoFillError("未找到标签输入框");
        for (const tag of normalizedTags.slice(0, 10)) {
          tagInput.focus();
          setNativeInputValue(tagInput, tag);
          const enterEventInit: KeyboardEventInit = {
            bubbles: true,
            cancelable: true,
            key: "Enter",
            code: "Enter",
            keyCode: 13,
            which: 13,
          };
          tagInput.dispatchEvent(new KeyboardEvent("keydown", enterEventInit));
          tagInput.dispatchEvent(new KeyboardEvent("keyup", enterEventInit));
          const deadline = Date.now() + 2000;
          let added = false;
          while (true) {
            const chips = Array.from(document.querySelectorAll("div.tag-pre-wrp > div.label-item-v2-container"));
            if (chips.some((chip) => (chip.textContent ?? "").trim() === tag)) {
              added = true;
              break;
            }
            if (Date.now() >= deadline) break;
            await sleep(100);
          }
          if (!added) {
            throw new BilibiliVideoFillError(`标签未能添加：${tag}`);
          }
        }
      }

      async function applyCategory(category: string | number): Promise<void> {
        const categoryText = String(category);
        const typeItem = Array.from(document.querySelectorAll<HTMLElement>("span.type-item, div.type-item")).find(
          (el) => el.textContent?.includes(categoryText),
        );
        if (typeItem) {
          typeItem.click();
          await sleep(500);
          return;
        }
        throw new BilibiliVideoFillError("未能设置视频分区，请手动选择分区");
      }

      try {
        const {
          content,
          video,
          title,
          tags,
          cover,
          cover4x3,
          horizontalCover,
          verticalCover,
          description,
          original,
          category,
        } = data.data as VideoData;
        const videoDescription = description ?? content;

        const wideCover = horizontalCover ?? cover;
        if (cover4x3 && !wideCover) {
          throw new BilibiliVideoFillError("请同时提供 16:9 主封面和 4:3 封面");
        }
        if (!video) throw new BilibiliVideoFillError("缺少视频文件");
        if (!title?.trim()) throw new BilibiliVideoFillError("缺少视频标题");
        if (!(videoDescription ?? "").trim()) throw new BilibiliVideoFillError("缺少视频简介");

        const authentication = detectBlockingAuthDialog();
        if (authentication) throw new BilibiliVideoFillError(authentication);
        if (hasVisibleDraftRestorePrompt()) {
          throw new BilibiliVideoFillError("B站页面有未提交的视频草稿，请先选择「继续编辑」或「不用了」后重试");
        }
        // Resolve both files before uploading video. A retry can recover a failed source URL.
        const pair =
          cover4x3 && wideCover
            ? await Promise.all([coverImage(wideCover, "16:9"), coverImage(cover4x3, "4:3")])
            : undefined;
        const marker = JSON.stringify([video.name, video.size, video.url]);
        if (document.documentElement.dataset.multipostBiliVideo !== marker) {
          await waitForElementOptional('input[type="file"]');
          if (hasVisibleDraftRestorePrompt()) {
            throw new BilibiliVideoFillError("B站页面有未提交的视频草稿，请先选择「继续编辑」或「不用了」后重试");
          }
          if (document.querySelector('input[placeholder="请输入稿件标题"]')) {
            throw new BilibiliVideoFillError("B站页面已有视频，请核对或清除后再填充，避免重复上传");
          }
          console.info("[MultiPost:step]", "上传视频…");
          await waitForElementOptional('input[type="file"]');
          await sleep(500);

          const response = await fetch(video.url);
          if (!response.ok) throw new BilibiliVideoFillError(`视频下载失败 HTTP ${response.status}`);
          const blob = await response.arrayBuffer();
          const extMatch = video.name?.match(/\.([^.]+)$/);
          const extension = extMatch ? extMatch[1] : "mp4";
          const videoFile = new File([blob], `${title.trim()}.${extension}`, { type: video.type || "video/mp4" });

          const fileInput = (await waitForElementOptional('input[type="file"]')) as HTMLInputElement | null;
          if (!fileInput) throw new BilibiliVideoFillError("未找到视频上传文件输入框");
          const dataTransfer = new DataTransfer();
          dataTransfer.items.add(videoFile);
          fileInput.files = dataTransfer.files;
          fileInput.dispatchEvent(new Event("change", { bubbles: true }));
          fileInput.dispatchEvent(new Event("input", { bubbles: true }));
          document.documentElement.dataset.multipostBiliVideo = marker;
        }

        console.info("[MultiPost:step]", "等待视频处理…");
        await waitForVideoUploadCompletion();

        console.info("[MultiPost:step]", "填写标题和正文…");
        const titleInput =
          ((await waitForElementOptional('input[maxlength="80"][type="text"]')) as HTMLInputElement | null) ||
          ((await waitForElementOptional(
            'input.input-val[type="text"][maxlength="80"]',
            5000,
          )) as HTMLInputElement | null);
        if (!titleInput) throw new BilibiliVideoFillError("未找到标题输入框");
        setNativeInputValue(titleInput, title.trim());
        await sleep(200);
        if (titleInput.value.trim() !== title.trim()) {
          throw new BilibiliVideoFillError("标题未能写入 B 站控件");
        }

        const editor = (await waitForElementOptional('div.ql-editor[contenteditable="true"]')) as HTMLDivElement | null;
        if (!editor) throw new BilibiliVideoFillError("未找到简介编辑器");
        await fillQuillPlainText(editor, videoDescription.trim());

        let originalDeclarationMissing = false;
        let originalDeclarationError: string | null = null;
        if (original === true || original === false) {
          if (!applyOriginalDeclaration(original)) {
            originalDeclarationMissing = true;
            originalDeclarationError = original ? "未找到自制原创声明选项" : "未找到转载原创声明选项";
          }
        }

        if (category !== undefined && category !== null && String(category).trim() !== "") {
          console.info("[MultiPost:step]", "选择分区…");
          await applyCategory(category);
        }

        if (tags) {
          if (tags.length > 0) console.info("[MultiPost:step]", "添加标签…");
          await applyTags(tags);
        }

        // B 站主封面位固定横版 16:9，不随源视频竖横变化
        const coverToUpload = wideCover ?? verticalCover;
        if (pair) {
          await uploadCover(pair[0], pair[1]);
        } else if (coverToUpload) {
          await uploadCover(await coverImage(coverToUpload, "16:9"));
        }

        console.info("[MultiPost:step]", "检查填充结果…");
        if (titleInput.value.trim() !== title.trim()) {
          throw new BilibiliVideoFillError("标题校验失败");
        }
        const actualDescription = Array.from(editor.querySelectorAll(":scope > p"), (p) => p.textContent ?? "")
          .join("\n")
          .trim();
        if (actualDescription !== videoDescription.replace(/\r\n/g, "\n").trim()) {
          throw new BilibiliVideoFillError("简介校验失败");
        }

        const missing: string[] = [];
        const declaration = document.querySelector<HTMLInputElement>(
          'input[placeholder="请选择符合您视频内容的创作声明"]',
        );
        if (declaration && !declaration.value.trim()) missing.push("创作声明");
        // B站 folded 自制/转载 into the 创作声明 dropdown; only list it separately when that dropdown is absent.
        if (originalDeclarationMissing && !declaration) missing.push("原创/转载声明");
        const coverSection = document.querySelector<HTMLElement>(".cover-main");
        if (coverSection?.innerText.includes("添加封面")) missing.push("封面");
        if (
          document.querySelector('input[placeholder="按回车键Enter创建标签"]') &&
          !document.querySelector("div.tag-pre-wrp > div.label-item-v2-container")
        )
          missing.push("至少一个标签");
        if (missing.length) {
          if (data.isAutoPublish === true) {
            if (originalDeclarationError) {
              throw new BilibiliVideoFillError(originalDeclarationError);
            }
            throw new BilibiliVideoFillError(`视频和正文已填好，请在B站补充${missing.join("、")}后再确认发布`);
          }
          return __mpFinish(true, undefined, `请在B站补充：${missing.join("、")}`);
        }

        if (data.isAutoPublish === true) {
          console.info("[MultiPost:step]", "点击发布…");
          if (cover4x3 && (syncPrompt() || findDoneButton()?.getClientRects().length)) {
            throw new BilibiliVideoFillError("封面尚未确认，请手动核对 4:3 和 16:9 图片");
          }
          const submitButton = document.querySelector("span.submit-add") as HTMLElement | null;
          if (!submitButton) throw new BilibiliVideoFillError('未找到"发布"按钮');
          submitButton.click();
        }
      } catch (error) {
        if (error instanceof BilibiliVideoFillError) {
          console.error(error.message);
          throw error;
        }
        console.error("Bilibili 视频发布过程中出错:", error);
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
