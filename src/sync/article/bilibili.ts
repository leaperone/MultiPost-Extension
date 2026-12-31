import type { ArticleData, FileData, InjectorOutcome, SyncData } from "~sync/common";

export async function ArticleBilibili(data: SyncData): Promise<InjectorOutcome> {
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

      // 等待元素出现
      async function waitForElement(selector: string): Promise<Element | null> {
        return new Promise((resolve) => {
          const element = document.querySelector(selector);
          if (element) {
            resolve(element);
            return;
          }

          const observer = new MutationObserver(() => {
            const element = document.querySelector(selector);
            if (element) {
              observer.disconnect();
              resolve(element);
            }
          });

          observer.observe(document.body, {
            childList: true,
            subtree: true,
          });

          // 设置超时
          setTimeout(() => {
            observer.disconnect();
            resolve(null);
          }, 10000);
        });
      }

      // 显示进度提示
      function showProgress(message: string) {
        // 创建或更新漂浮提示
        let host = document.getElementById("multipost-progress");
        if (!host) {
          host = document.createElement("div");
          host.id = "multipost-progress";
          host.style.position = "fixed";
          host.style.bottom = "20px";
          host.style.right = "20px";
          host.style.zIndex = "9999";
          document.body.appendChild(host);

          const shadow = host.attachShadow({ mode: "open" });
          shadow.innerHTML = `
        <style>
          .float-tip {
            background: #1e293b;
            color: white;
            padding: 12px 16px;
            border-radius: 8px;
            font-size: 14px;
            box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);
          }
        </style>
        <div class="float-tip"></div>
      `;
        }

        const tip = host.shadowRoot?.querySelector(".float-tip") as HTMLDivElement;
        if (tip) {
          tip.textContent = message;
        }
      }

      // 获取B站CSRF令牌
      function getBiliJct(): string {
        const biliJct = document.cookie
          .split(";")
          .find((c) => c.trim().startsWith("bili_jct="))
          ?.trim()
          .split("=")[1];

        console.debug("biliJct", biliJct);
        return biliJct || "";
      }

      // 获取buvid3
      function getBuvid3(): string {
        const buvid = document.cookie
          .split(";")
          .find((c) => c.trim().startsWith("buvid3="))
          ?.trim()
          .split("=")[1];

        console.debug("buvid", buvid);
        return buvid || "";
      }

      // 上传单个图片
      async function uploadSingleImage(fileInfo: FileData): Promise<string | null> {
        const __mpRun = async () => {
          try {
            if (!fileInfo) return null;

            console.debug("uploadDynamicImage", fileInfo);
            const blob = await (await fetch(fileInfo.url)).blob();

            const formData = new FormData();
            formData.append("file_up", blob);
            formData.append("biz", "new_dyn");
            formData.append("category", "daily");
            formData.append("csrf", getBiliJct());

            try {
              const response = await fetch("https://api.bilibili.com/x/dynamic/feed/draw/upload_bfs", {
                method: "POST",
                body: formData,
                headers: {
                  Cookie: `bili_jct=${getBiliJct()}; buvid3=${getBuvid3()};`,
                },
                credentials: "include",
              });

              if (!response.ok) throw Error(`HTTP error! status: ${response.status}`);

              const result = await response.json();
              console.debug("Image upload result:", result);

              if (result.code === 0 && result.data) {
                return result.data.image_url;
              }

              throw Error(`Upload failed: ${result.message}`);
            } catch (error) {
              console.error("Error uploading image:", error);
            }

            return null;
          } catch (error) {
            console.debug("上传图片失败:", error);
            return null;
          }
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("media_upload", __mpRun, "unknown");
        return __mpRun();
      }

      // 处理文章内容中的图片
      async function processContent(htmlContent: string, imageDatas: FileData[]): Promise<string> {
        const parser = new DOMParser();
        const doc = parser.parseFromString(htmlContent, "text/html");
        const images = Array.from(doc.getElementsByTagName("img"));

        console.debug("images", images);

        for (let i = 0; i < images.length; i++) {
          const img = images[i];
          showProgress(`正在上传第 ${i + 1}/${images.length} 张图片`);

          const src = img.getAttribute("src");
          if (src) {
            console.debug("try replace ", src);
            const fileInfo = imageDatas.find((f) => f.url === src);
            const newUrl = await uploadSingleImage(fileInfo);
            if (newUrl) {
              img.setAttribute("src", newUrl);
            }
          }
        }

        return doc.body.innerHTML;
      }

      // 上传封面到 BFS,返回可填入 banner_url 的 URL。失败时返回空串。
      async function uploadBanner(cover?: FileData): Promise<string> {
        const __mpRun = async () => {
          if (!cover?.url) return "";
          const uploaded = await uploadSingleImage(cover);
          return uploaded || "";
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("cover_upload", __mpRun, "unknown");
        return __mpRun();
      }

      // 发布文章
      async function publishArticle(articleData: ArticleData): Promise<string | null> {
        const __mpRun = async () => {
          const processedContent = await processContent(articleData.htmlContent, articleData.images || []);
          const bannerUrl = await uploadBanner(articleData.cover);

          const formData = new FormData();
          formData.append("title", articleData.title?.slice(0, 40) || "");
          formData.append("content", processedContent || "");
          formData.append("summary", articleData.digest || "");
          formData.append("banner_url", bannerUrl);

          const parser = new DOMParser();
          const doc = parser.parseFromString(articleData.htmlContent || "", "text/html");
          const wordCount = doc.documentElement.textContent?.length || 0;

          // B 站专栏分类（category）和分区 ID（tid）允许用户在 SyncData 中指定。
          // 若未指定保持 0，B 站会让用户在草稿页二次选择。
          const tidValue = String(articleData.category ?? 0);
          const tagsValue = (articleData.tags ?? []).join(",");

          formData.append("words", wordCount.toString());
          formData.append("category", "0");
          formData.append("list_id", "0");
          formData.append("tid", tidValue);
          // reprint=1 转载,reprint=0 原创(默认按原创发,与下方 original 字段保持一致)
          formData.append("reprint", articleData.original === false ? "1" : "0");
          formData.append("tags", tagsValue);
          formData.append("image_urls", "");
          formData.append("origin_image_urls", "");
          formData.append("dynamic_intro", articleData.digest || "");
          formData.append("media_id", "0");
          formData.append("spoiler", "0");
          formData.append("original", articleData.original === false ? "0" : "1");
          formData.append("top_video_bvid", "");
          formData.append("csrf", getBiliJct());

          console.debug("formData", formData);

          try {
            const response = await fetch("https://api.bilibili.com/x/article/creative/draft/addupdate", {
              method: "POST",
              body: formData,
              credentials: "include",
            });

            const result = await response.json();
            console.debug("result", result);

            if (result.code === 0) {
              console.debug("草稿发布成功");
              return result.data.aid;
            }
            console.debug("草稿发布失败", result.message);
            return null;
          } catch (error) {
            console.debug("发布过程出错:", error);
            return null;
          }
        };
        const __mp = (
          globalThis as { __mpSpan?: <T>(step: string, run: () => Promise<T>, outcome: string) => Promise<T> }
        ).__mpSpan;
        if (typeof __mp === "function") return await __mp("submit", __mpRun, "unknown");
        return __mpRun();
      }

      // 主流程
      async function main() {
        try {
          // 等待B站编辑器元素加载
          await waitForElement('textarea[placeholder="请输入标题（建议30字以内）"]');

          showProgress("正在同步文章到B站...");

          const articleId = await publishArticle(articleData);

          if (articleId) {
            showProgress("草稿发布成功，即将前往预览...");

            if (!data.isAutoPublish) {
              // 跳转到B站草稿编辑页
              setTimeout(() => {
                window.location.href = `https://member.bilibili.com/article-text/home?aid=${articleId}`;
              }, 1000);
            }

            setTimeout(() => {
              const host = document.getElementById("multipost-progress");
              if (host) document.body.removeChild(host);
            }, 3000);

            return;
          }

          alert("同步出了点问题，请稍后再试...");
        } catch (error) {
          console.debug("发布文章失败:", error);

          showProgress("同步失败，请重试");
          setTimeout(() => {
            const host = document.getElementById("multipost-progress");
            if (host) document.body.removeChild(host);
          }, 3000);

          throw error;
        }
      }

      // 开始执行
      main();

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
