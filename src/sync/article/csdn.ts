import type { ArticleData, FileData, InjectorOutcome, SyncData } from "~sync/common";

interface UploadConfig {
  filePath: string;
  policy: string;
  accessId: string;
  signature: string;
  callbackUrl: string;
  callbackBody: string;
  callbackBodyType: string;
  customParam: {
    rtype: string;
    watermark: string;
    templateName: string;
    filePath: string;
    isAudit: boolean;
    "x-image-app": string;
    type: string;
    "x-image-suffix": string;
    username: string;
  };
}

export async function ArticleCSDN(data: SyncData): Promise<InjectorOutcome> {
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
      console.log("ArticleCSDN", data);

      const articleData = data.data as ArticleData;

      // 使用浏览器原生 crypto API 的 signCSDN 函数
      async function signCSDN({
        method,
        accept,
        contentType,
        caKey,
        nonce,
        apiPath,
        hmac,
      }: {
        method: string;
        accept: string;
        contentType: string;
        caKey: string;
        nonce: string;
        apiPath: string;
        hmac: string;
      }): Promise<string> {
        const signContent = `${method}\n${accept}\n\n${contentType}\n\nx-ca-key:${caKey}\nx-ca-nonce:${nonce}\n${apiPath}`;
        const encoder = new TextEncoder();
        const data = encoder.encode(signContent);
        const keyData = encoder.encode(hmac);

        // 创建密钥
        const key = await crypto.subtle.importKey("raw", keyData, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);

        // 生成签名
        const signature = await crypto.subtle.sign("HMAC", key, data);

        // 转换为 Base64
        return btoa(String.fromCharCode(...new Uint8Array(signature)));
      }

      // 获取图片上传配置
      async function getUploadConfig(): Promise<UploadConfig> {
        const params = new URLSearchParams({
          type: "blog",
          rtype: "blog_picture",
          "x-image-template": "standard",
          "x-image-app": "direct_blog",
          "x-image-dir": "direct",
          "x-image-suffix": "png",
        });

        const url = `https://imgservice.csdn.net/direct/v1.0/image/obs/upload?${params.toString()}`;
        const response = await fetch(url, {
          method: "GET",
          credentials: "include",
        });
        const result = await response.json();
        return result.data;
      }

      // 上传单个图片
      async function uploadSingleImage(fileInfo: FileData, retryCount = 3): Promise<string | null> {
        const __mpRun = async () => {
          console.log(`开始上传图片: ${fileInfo.name}`);

          for (let i = 0; i < retryCount; i++) {
            try {
              const config = await getUploadConfig();
              const response = await fetch(fileInfo.url);
              if (!response.ok) {
                throw new Error(`获取图片失败: ${response.status}`);
              }

              const blob = await response.blob();
              const file = new File([blob], fileInfo.name, { type: fileInfo.type });

              const formData = new FormData();
              formData.append("key", config.filePath);
              formData.append("policy", config.policy);
              formData.append("AccessKeyId", config.accessId);
              formData.append("signature", config.signature);
              formData.append("callbackUrl", config.callbackUrl);
              formData.append("callbackBody", config.callbackBody);
              formData.append("callbackBodyType", config.callbackBodyType);
              formData.append("x:rtype", config.customParam.rtype);
              formData.append("x:watermark", config.customParam.watermark);
              formData.append("x:templateName", config.customParam.templateName);
              formData.append("x:filePath", config.customParam.filePath);
              formData.append("x:isAudit", config.customParam.isAudit.toString());
              formData.append("x:x-image-app", config.customParam["x-image-app"]);
              formData.append("x:type", config.customParam.type);
              formData.append("x:x-image-suffix", config.customParam["x-image-suffix"]);
              formData.append("x:username", config.customParam.username);
              formData.append("file", file);

              const uploadResponse = await fetch("https://csdn-img-blog.obs.cn-north-4.myhuaweicloud.com/", {
                method: "POST",
                body: formData,
                credentials: "include",
              });

              if (!uploadResponse.ok) {
                throw new Error(`上传失败: ${uploadResponse.status}`);
              }

              const result = await uploadResponse.json();
              if (result?.data?.imageUrl) {
                console.log(`图片上传成功: ${result.data.imageUrl}`);
                return result.data.imageUrl;
              }
              throw new Error("上传返回数据格式错误");
            } catch (error) {
              console.error(`第 ${i + 1} 次上传失败:`, error);
              if (i === retryCount - 1) {
                return null;
              }
              await new Promise((resolve) => setTimeout(resolve, 1000 * (i + 1)));
            }
          }
          return null;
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

        console.log(`处理文章图片，共 ${images.length} 张`);

        const uploadPromises = images.map(async (img) => {
          const src = img.getAttribute("src");
          if (!src) return;

          const fileInfo = imageDatas.find((f) => f.url === src);
          if (!fileInfo) return;

          const newUrl = await uploadSingleImage(fileInfo);
          if (newUrl) {
            img.setAttribute("src", newUrl);
          } else {
            console.error(`图片处理失败: ${src}`);
          }
        });

        await Promise.all(uploadPromises);
        return doc.body.innerHTML;
      }

      // 发布文章
      async function publishArticle(articleData: ArticleData): Promise<string | null> {
        const __mpRun = async () => {
          console.log("开始发布文章:", articleData.title);

          articleData.htmlContent = await processContent(articleData.htmlContent, articleData.images);

          let coverUrl = "";
          if (articleData.cover) {
            coverUrl = await uploadSingleImage(articleData.cover);
          }

          const apiPath = "/blog-console-api/v1/postedit/saveArticle";
          const caKey = "203803574";
          const nonce = crypto.randomUUID();
          const signature = await signCSDN({
            method: "POST",
            accept: "*/*",
            contentType: "application/json",
            caKey,
            nonce,
            apiPath,
            hmac: "9znpamsyl2c7cdrr9sas0le9vbc3r6ba",
          });

          // 消费用户字段:tags 用逗号拼接,original=false 时改成转载
          const tagsValue = articleData.tags?.length ? articleData.tags.join(",") : "经验分享";
          const articleType = articleData.original === false ? "repost" : "original";
          const scheduledTime = articleData.scheduledPublishTime
            ? Math.floor(articleData.scheduledPublishTime / 1000)
            : 0;
          const categoryValue =
            typeof articleData.category === "string" || typeof articleData.category === "number"
              ? String(articleData.category)
              : "";

          const requestBody = {
            article_id: "",
            title: articleData.title?.slice(0, 100),
            description: articleData.digest?.slice(0, 256),
            content: articleData.htmlContent,
            markdowncontent: "",
            tags: tagsValue,
            categories: categoryValue,
            type: articleType,
            status: 2,
            read_type: "public",
            reason: "",
            resource_url: "",
            resource_id: "",
            original_link: "",
            authorized_status: false,
            check_original: false,
            editor_type: 0,
            plan: [],
            vote_id: 0,
            scheduled_time: scheduledTime,
            level: "1",
            cover_type: 1,
            cover_images: [coverUrl || ""],
            not_auto_saved: 0,
            is_new: 1,
          };

          try {
            const response = await fetch(`https://bizapi.csdn.net${apiPath}`, {
              method: "POST",
              credentials: "include",
              headers: {
                "Content-Type": "application/json",
                "x-ca-key": caKey,
                "x-ca-nonce": nonce,
                "x-ca-signature": signature,
                "x-ca-signature-headers": "x-ca-key,x-ca-nonce",
              },
              body: JSON.stringify(requestBody),
            });

            if (!response.ok) {
              console.error("发布请求失败:", response.status);
              return null;
            }

            const result = await response.json();
            if (result.code === 200) {
              console.log("文章发布成功，ID:", result.data.article_id);
              return result.data.article_id;
            }
            console.error("发布失败:", result);
            return null;
          } catch (error) {
            console.error("发布过程出错:", error);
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
      const host = document.createElement("div") as HTMLDivElement;
      const tip = document.createElement("div") as HTMLDivElement;

      try {
        // 添加漂浮提示
        host.style.position = "fixed";
        host.style.bottom = "20px";
        host.style.right = "20px";
        host.style.zIndex = "9999";
        document.body.appendChild(host);

        const shadow = host.attachShadow({ mode: "open" });

        tip.innerHTML = `
      <style>
        .float-tip {
          background: #1e293b;
          color: white;
          padding: 12px 16px;
          border-radius: 8px;
          font-size: 14px;
          box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.1);
          animation: slideIn 0.3s ease-out;
        }
        @keyframes slideIn {
          from {
            transform: translateY(100%);
            opacity: 0;
          }
          to {
            transform: translateY(0);
            opacity: 1;
          }
        }
      </style>
      <div class="float-tip">
        正在同步文章到CSDN...
      </div>
    `;
        shadow.appendChild(tip);

        const articleId = await publishArticle(articleData);

        if (articleId) {
          (tip.querySelector(".float-tip") as HTMLDivElement).textContent = "文章同步成功！";

          setTimeout(() => {
            document.body.removeChild(host);
          }, 3000);

          if (!data.isAutoPublish) {
            window.location.href = `https://mp.csdn.net/mp_blog/creation/editor/${articleId}`;
          }
        }
      } catch (error) {
        if (document.body.contains(host)) {
          const floatTip = tip.querySelector(".float-tip") as HTMLDivElement;
          floatTip.textContent = "同步失败，请重试";
          floatTip.style.backgroundColor = "#dc2626";

          setTimeout(() => {
            document.body.removeChild(host);
          }, 3000);
        }

        console.error("发布文章失败:", error);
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
