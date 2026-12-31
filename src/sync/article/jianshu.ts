import type { ArticleData, FileData, InjectorOutcome, SyncData } from "~sync/common";

// 上传图片的配置接口
interface UploadConfig {
  token: string;
  key: string;
}

export async function ArticleJianshu(data: SyncData): Promise<InjectorOutcome> {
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

      console.log("ArticleJianshu", data);

      const articleData = data.data as ArticleData;

      // 获取图片上传配置
      async function getUploadConfig(filename: string): Promise<UploadConfig> {
        const params = new URLSearchParams({ filename });
        const url = `https://www.jianshu.com/upload_images/token.json?${params.toString()}`;
        const response = await fetch(url, {
          method: "GET",
          credentials: "include",
        });
        return await response.json();
      }

      // 上传单个图片
      async function uploadImage(fileInfo: FileData): Promise<string | null> {
        console.log("uploadImage", fileInfo);

        const config = await getUploadConfig(fileInfo.name);

        const response = await fetch(fileInfo.url);
        const blob = await response.blob();

        const formData = new FormData();
        formData.append("token", config.token);
        formData.append("key", config.key);
        formData.append("file", blob, fileInfo.name);
        formData.append("x:protocol", "https");

        try {
          const uploadResponse = await fetch("https://upload.qiniup.com/", {
            method: "POST",
            body: formData,
          });

          if (!uploadResponse.ok) {
            throw new Error(`HTTP error! status: ${uploadResponse.status}`);
          }

          const result = await uploadResponse.json();
          console.log("Image upload result:", result);

          return result?.url || null;
        } catch (error) {
          console.log("Error uploading image:", error);
          report("media_upload", "failed", "transport_failed");
          return null;
        }
      }

      // 处理文章内容中的图片
      async function processContent(htmlContent: string, imageDatas: FileData[]): Promise<string> {
        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlContent, "text/html");
        const images = doc.getElementsByTagName("img");

        console.log("images", images);

        for (let i = 0; i < images.length; i++) {
          const img = images[i];
          const src = img.getAttribute("src");

          if (src) {
            console.log("try replace ", src);
            const fileInfo = imageDatas.find((f) => f.url === src);
            if (!fileInfo) continue; // External images stay as-is.
            const newUrl = await uploadImage(fileInfo);
            if (newUrl) {
              img.setAttribute("src", newUrl);
            }
          }
        }

        return doc.body.innerHTML;
      }

      // Markdown notes (note_type 2) need Markdown content with re-hosted image URLs.
      async function processMarkdown(markdown: string, imageDatas: FileData[]): Promise<string> {
        let result = markdown;
        const seen = new Set<string>();
        for (const match of markdown.matchAll(/!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g)) {
          const src = match[1];
          if (seen.has(src)) continue;
          seen.add(src);
          const fileInfo = imageDatas.find((f) => f.url === src);
          if (!fileInfo) continue;
          const newUrl = await uploadImage(fileInfo);
          if (newUrl) result = result.split(src).join(newUrl);
        }
        return result;
      }

      // 发布文章
      async function publishArticle(articleData: ArticleData): Promise<string | null> {
        const __mpRun = async () => {
          // 获取笔记本列表
          const notebooksResponse = await fetch("https://www.jianshu.com/author/notebooks", {
            method: "GET",
            credentials: "include",
          });

          if (!notebooksResponse.ok) {
            console.error(`HTTP error! status: ${notebooksResponse.status}`);
            report("text_fill", "failed", "transport_failed");
            return null;
          }

          const notebooks = await notebooksResponse.json();
          console.log("Notebooks:", notebooks);

          const notebookId = notebooks[0]?.id || null;

          // 创建新文章
          const createResponse = await fetch("https://www.jianshu.com/author/notes", {
            method: "POST",
            credentials: "include",
            headers: {
              accept: "application/json",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              notebook_id: notebookId,
              title: articleData.title,
              at_bottom: false,
            }),
          });

          if (!createResponse.ok) {
            console.error(`HTTP error! status: ${createResponse.status}`);
            report("text_fill", "failed", "transport_failed");
            return null;
          }

          const createResult = await createResponse.json();
          console.log("result", createResult);

          const noteId = createResult.id;
          // The note inherits the author's default editor; Markdown notes must receive Markdown, not HTML.
          const useMarkdown = createResult.note_type === 2 && Boolean(articleData.markdownContent?.trim());
          const noteContent = useMarkdown
            ? await processMarkdown(articleData.markdownContent, articleData.images || [])
            : await processContent(articleData.htmlContent, articleData.images || []);

          // 更新文章内容
          const updateResponse = await fetch(`https://www.jianshu.com/author/notes/${noteId}`, {
            method: "PUT",
            credentials: "include",
            headers: {
              accept: "application/json",
              "Content-Type": "application/json",
            },
            body: JSON.stringify({
              id: noteId,
              autosave_control: 1,
              title: articleData.title,
              content: noteContent,
            }),
          });

          if (!updateResponse.ok) {
            console.error(`HTTP error! status: ${updateResponse.status}`);
            report("text_fill", "failed", "transport_failed");
            return null;
          }

          const updateResult = await updateResponse.json();
          console.log("updateResult", updateResult);

          if (createResult.id) {
            console.log("草稿发布成功");
            report("text_fill", "succeeded");
            return `https://www.jianshu.com/writer#/notebooks/${notebookId}/notes/${noteId}/writing`;
          }
          console.error("草稿发布失败", createResult.message);
          report("text_fill", "failed", "execution_failed");
          return null;
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("submit", __mpRun, "unknown");
        return __mpRun();
      }

      // 主流程
      const publishUrl = await publishArticle(articleData);

      if (publishUrl) {
        if (!data.isAutoPublish) {
          window.location.href = publishUrl;
          window.location.reload();
        }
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
