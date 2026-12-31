/**
 * Aliyun article publishing (experimental, needs live verification).
 *
 * Aliyun ARTICLE DOM path.
 */
import type { ArticleData, FileData, InjectorOutcome, SyncData } from "~sync/common";

export async function ArticleAliyun(data: SyncData): Promise<InjectorOutcome> {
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
      const articleData = data.data as ArticleData;

      interface AliyunUploadUrlResult {
        data?: {
          uploadUrl?: string;
          imageUrl?: string;
        };
      }

      function sleep(ms: number): Promise<void> {
        return new Promise((resolve) => setTimeout(resolve, ms));
      }

      function waitForElement(selector: string, timeout = 15000): Promise<Element> {
        return new Promise((resolve, reject) => {
          const element = document.querySelector(selector);
          if (element) {
            resolve(element);
            return;
          }

          const observer = new MutationObserver(() => {
            const found = document.querySelector(selector);
            if (found) {
              observer.disconnect();
              resolve(found);
            }
          });

          observer.observe(document.body, { childList: true, subtree: true });

          setTimeout(() => {
            observer.disconnect();
            reject(new Error(`Element with selector "${selector}" not found within ${timeout}ms`));
          }, timeout);
        });
      }

      async function waitForElementOptional(selector: string, timeout = 15000): Promise<Element | null> {
        return waitForElement(selector, timeout).catch(() => null);
      }

      function getCookie(name: string): string | null {
        const value = `; ${document.cookie}`;
        const parts = value.split(`; ${name}=`);
        return parts.length === 2 ? (parts.pop()?.split(";").shift() ?? null) : null;
      }

      function setControlValue(element: HTMLInputElement | HTMLTextAreaElement, value: string): void {
        const prototype =
          element instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
        const valueSetter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
        if (valueSetter) {
          valueSetter.call(element, value);
        } else {
          element.value = value;
        }
        element.dispatchEvent(new Event("input", { bubbles: true }));
        element.dispatchEvent(new Event("change", { bubbles: true }));
      }

      async function createFile(fileData: FileData): Promise<File | null> {
        try {
          const response = await fetch(fileData.url);
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const blob = await response.blob();
          return new File([blob], fileData.name, { type: fileData.type || blob.type || "application/octet-stream" });
        } catch {
          console.warn("Aliyun inline image fetch failed; skipping inline image");
          return null;
        }
      }

      async function uploadInlineImage(fileData: FileData): Promise<string | null> {
        const csrf = getCookie("c_csrf");
        if (!csrf) {
          console.debug("Aliyun c_csrf cookie not found; keeping original inline image URL");
          return null;
        }

        const file = await createFile(fileData);
        if (!file) return null;

        try {
          const uploadUrlResponse = await fetch(
            `https://developer.aliyun.com/developer/api/image/getImageUploadUrl?p_csrf=${csrf}`,
            {
              method: "POST",
              body: JSON.stringify({
                imageName: fileData.name,
                imageSize: fileData.size ?? file.size,
              }),
              headers: {
                "Content-Type": "application/json",
              },
              credentials: "include",
            },
          );
          if (!uploadUrlResponse.ok) throw new Error(`HTTP ${uploadUrlResponse.status}`);

          const uploadUrlResult = (await uploadUrlResponse.json()) as AliyunUploadUrlResult;
          const uploadUrl = uploadUrlResult.data?.uploadUrl?.replace(/^http:\/\//, "https://");
          const imageUrl = uploadUrlResult.data?.imageUrl || null;
          if (!uploadUrl || !imageUrl) {
            console.debug("aliyun: invalid upload-url response; skipping inline image");
            return null;
          }

          const uploadResponse = await fetch(uploadUrl, {
            method: "PUT",
            body: file,
            headers: {
              "x-oss-meta-author": "ucc",
              "content-type": file.type,
            },
          });
          if (!uploadResponse.ok) throw new Error(`HTTP ${uploadResponse.status}`);

          return imageUrl;
        } catch {
          console.warn("Aliyun inline image upload failed; keeping original inline image URL");
          return null;
        }
      }

      async function rewriteInlineImages(htmlContent: string, images: FileData[]): Promise<string> {
        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlContent, "text/html");
        const imageElements = Array.from(doc.getElementsByTagName("img"));

        for (const imageElement of imageElements) {
          const src = imageElement.getAttribute("src");
          if (!src) continue;

          const imageData = images.find((image) => image.url === src);
          if (!imageData) {
            console.debug("Aliyun inline image data not found; keeping original inline image URL");
            continue;
          }

          const newSrc = await uploadInlineImage(imageData);
          if (newSrc) {
            imageElement.setAttribute("src", newSrc);
          }
        }

        return doc.body.innerHTML;
      }

      async function rewriteMarkdownImages(markdownContent: string, images: FileData[]): Promise<string> {
        let processedContent = markdownContent;
        const matches = Array.from(markdownContent.matchAll(/!\[([^\]]*)\]\(([^)]+)\)/g));

        for (const match of matches) {
          const [fullMatch, alt, src] = match;
          const imageData = images.find((image) => image.url === src);
          if (!imageData) continue;

          const newSrc = await uploadInlineImage(imageData);
          if (newSrc) {
            processedContent = processedContent.replace(fullMatch, `![${alt}](${newSrc})`);
          }
        }

        return processedContent;
      }

      function htmlToMarkdown(html: string): string {
        const parser = new DOMParser();
        const doc = parser.parseFromString(html, "text/html");

        const convert = (node: Node): string => {
          if (node.nodeType === Node.TEXT_NODE) {
            return node.textContent ?? "";
          }
          if (node.nodeType !== Node.ELEMENT_NODE) return "";
          const el = node as HTMLElement;
          const tag = el.tagName.toLowerCase();
          const children = Array.from(el.childNodes).map(convert).join("");

          if (/^h[1-6]$/.test(tag)) {
            const level = Number(tag[1]);
            return `\n\n${"#".repeat(level)} ${children.trim()}\n\n`;
          }
          if (tag === "p") return `\n\n${children.trim()}\n\n`;
          if (tag === "br") return "  \n";
          if (tag === "hr") return "\n\n---\n\n";
          if (tag === "strong" || tag === "b") return children.trim() ? `**${children.trim()}**` : "";
          if (tag === "em" || tag === "i") return children.trim() ? `*${children.trim()}*` : "";
          if (tag === "del" || tag === "s") return children.trim() ? `~~${children.trim()}~~` : "";
          if (tag === "code") {
            if (el.parentElement?.tagName.toLowerCase() === "pre") return el.textContent ?? "";
            return `\`${el.textContent ?? ""}\``;
          }
          if (tag === "pre") {
            const codeEl = el.querySelector("code");
            const langMatch = codeEl?.className?.match(/language-([\w-]+)/);
            const lang = langMatch ? langMatch[1] : "";
            const raw = (codeEl?.textContent ?? el.textContent ?? "").replace(/\n$/, "");
            return `\n\n\`\`\`${lang}\n${raw}\n\`\`\`\n\n`;
          }
          if (tag === "blockquote") {
            const quoted = children
              .trim()
              .split("\n")
              .map((line) => `> ${line}`)
              .join("\n");
            return `\n\n${quoted}\n\n`;
          }
          if (tag === "a") {
            const href = el.getAttribute("href");
            const text = children.trim() || href || "";
            return href ? `[${text}](${href})` : text;
          }
          if (tag === "img") {
            const src = el.getAttribute("src") ?? "";
            const alt = el.getAttribute("alt") ?? "";
            return src ? `![${alt}](${src})` : "";
          }
          if (tag === "ul") {
            const items = Array.from(el.children)
              .filter((c) => c.tagName.toLowerCase() === "li")
              .map((li) => `- ${convert(li).trim()}`);
            return `\n\n${items.join("\n")}\n\n`;
          }
          if (tag === "ol") {
            const items = Array.from(el.children)
              .filter((c) => c.tagName.toLowerCase() === "li")
              .map((li, index) => `${index + 1}. ${convert(li).trim()}`);
            return `\n\n${items.join("\n")}\n\n`;
          }
          return children;
        };

        return convert(doc.body)
          .replace(/\n{3,}/g, "\n\n")
          .trim();
      }

      async function prepareMarkdownBody(articleData: ArticleData): Promise<string> {
        const images = articleData.images ?? [];
        if (articleData.htmlContent) {
          const rewrittenHtml = await rewriteInlineImages(articleData.htmlContent, images);
          return htmlToMarkdown(rewrittenHtml) || articleData.markdownContent || "";
        }

        return rewriteMarkdownImages(articleData.markdownContent || "", images);
      }

      async function clickPublishButton(): Promise<void> {
        await sleep(1000);
        const buttons = Array.from(document.querySelectorAll("button, [role='button']")) as HTMLElement[];
        const publishButton = buttons.find((element) => {
          const text = element.textContent?.trim();
          return text === "发布" || text === "发布文章" || text?.includes("发布文章");
        });
        if (publishButton) {
          publishButton.dispatchEvent(new Event("click", { bubbles: true }));
        } else {
          console.debug("阿里云:未找到发布按钮");
        }
      }

      function canAutoPublish(required: { title: boolean; body: boolean }): boolean {
        const missing = [
          ["title", required.title],
          ["body", required.body],
        ].filter(([, filled]) => !filled);

        for (const [field] of missing) {
          console.error(`Aliyun required field ${field} not filled; skipping auto-publish`);
        }

        return missing.length === 0;
      }

      try {
        await waitForElementOptional('input[placeholder="请填写标题"], textarea.textarea');
        await sleep(1000);

        const required = {
          title: false,
          body: false,
        };

        const titleInput = document.querySelector('input[placeholder="请填写标题"]') as HTMLInputElement | null;
        if (titleInput) {
          setControlValue(titleInput, articleData.title || "");
          required.title = !!articleData.title;
        } else {
          console.debug("阿里云:未找到标题输入框");
        }

        const summaryTextarea = document.querySelector(
          'textarea[placeholder="请填写摘要"]',
        ) as HTMLTextAreaElement | null;
        if (summaryTextarea) {
          summaryTextarea.focus();
          setControlValue(summaryTextarea, articleData.digest || "");
        }

        const markdownTextarea = (document.querySelector('textarea[class="textarea"]') ??
          document.querySelector("textarea.textarea")) as HTMLTextAreaElement | null;
        if (!markdownTextarea) {
          console.debug("阿里云:未找到 Markdown 编辑器 textarea");
          return __mpFinish(true);
        }

        const markdownBody = await prepareMarkdownBody(articleData);
        markdownTextarea.focus();
        setControlValue(markdownTextarea, markdownBody);
        required.body = !!markdownBody;

        if (data.isAutoPublish === true && canAutoPublish(required)) {
          await clickPublishButton();
        }
      } catch (error) {
        console.error("阿里云文章发布出错:", error);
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
