import type { ArticleData, FileData, InjectorOutcome, SyncData } from "../common";

export async function ArticleCnblogs(data: SyncData): Promise<InjectorOutcome> {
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
      const article = data.data as ArticleData;
      async function waitForElement(selector: string, timeout = 15000): Promise<Element | null> {
        const existing = document.querySelector(selector);
        if (existing) return existing;
        return new Promise((resolve) => {
          const root = document.body || document.documentElement;
          if (!root) {
            resolve(null);
            return;
          }
          const observer = new MutationObserver(() => {
            const found = document.querySelector(selector);
            if (found) {
              observer.disconnect();
              clearTimeout(timer);
              resolve(found);
            }
          });
          const timer = setTimeout(() => {
            observer.disconnect();
            resolve(null);
          }, timeout);
          observer.observe(root, { childList: true, subtree: true });
        });
      }
      function cookie(name: string): string {
        const parts = `; ${document.cookie}`.split(`; ${name}=`);
        return parts.length === 2 ? parts.pop()?.split(";").shift() || "" : "";
      }
      async function uploadImage(file: FileData): Promise<string> {
        const source = await fetch(file.url);
        if (!source.ok) throw new Error(`博客园图片读取失败：HTTP ${source.status}`);
        const blob = await source.blob();
        const form = new FormData();
        form.append("image", new File([blob], file.name, { type: file.type || blob.type }));
        form.append("app", "blog");
        form.append("uploadType", "Paste");
        const response = await fetch("https://upload.cnblogs.com/v2/images/cors-upload", {
          method: "POST",
          body: form,
          headers: { "X-XSRF-TOKEN": decodeURIComponent(cookie("XSRF-TOKEN")) },
          credentials: "include",
          signal: AbortSignal.timeout(30000),
        });
        if (!response.ok) throw new Error(`博客园图片上传失败：HTTP ${response.status}`);
        const result = (await response.json()) as { imageUrl?: string; message?: string };
        if (!result.imageUrl) throw new Error(result.message || "博客园图片上传未返回地址");
        return result.imageUrl;
      }
      let markdown = article.markdownContent || article.htmlContent || "";
      for (const image of article.images || [])
        if (markdown.includes(image.url)) {
          try {
            markdown = markdown.split(image.url).join(await uploadImage(image));
          } catch (error) {
            console.error("博客园正文图片上传失败:", error);
            report("media_upload", "failed", "transport_failed");
          }
        }
      const title = (await waitForElement("input#post-title")) as HTMLInputElement | null;
      const editor = (await waitForElement("textarea#md-editor")) as HTMLTextAreaElement | null;
      if (!title || !editor) {
        report("text_fill", "failed", "execution_failed");
        return __mpFinish(true);
      }
      title.value = article.title || "";
      title.dispatchEvent(new Event("input", { bubbles: true }));
      title.dispatchEvent(new Event("change", { bubbles: true }));
      const summary = document.querySelector("textarea#summary") as HTMLTextAreaElement | null;
      if (summary && article.digest) {
        summary.focus();
        summary.value = article.digest;
        summary.dispatchEvent(new Event("input", { bubbles: true }));
        summary.dispatchEvent(new Event("change", { bubbles: true }));
      }
      editor.focus();
      editor.value = markdown;
      editor.dispatchEvent(new Event("input", { bubbles: true }));
      editor.dispatchEvent(new Event("change", { bubbles: true }));
      report("text_fill", "succeeded");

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
