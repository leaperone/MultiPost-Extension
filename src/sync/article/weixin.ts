import type { ArticleData, InjectorOutcome, SyncData } from "~sync/common";

interface WeixinUploadResult {
  fileId: number;
  url: string;
}

interface CropedImage {
  url: string;
  fileId: number;
  height: number;
  width: number;
  ratio?: string;
}

interface CropConfig {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  x1_abs: number;
  y1_abs: number;
  x2_abs: number;
  y2_abs: number;
}

interface ShareImageInfo {
  url: string;
  fileId: number;
  height: number;
  width: number;
}

export async function ArticleWeixin(data: SyncData): Promise<InjectorOutcome> {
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
      async function waitForBody(timeout = 10000): Promise<void> {
        if (document.querySelector("#body")) return;
        await new Promise<void>((resolve) => {
          const root = document.body || document.documentElement;
          if (!root) {
            resolve();
            return;
          }
          const observer = new MutationObserver(() => {
            if (document.querySelector("#body")) {
              observer.disconnect();
              clearTimeout(timer);
              resolve();
            }
          });
          const timer = setTimeout(() => {
            observer.disconnect();
            resolve();
          }, timeout);
          observer.observe(root, { childList: true, subtree: true });
        });
      }

      function parseWeixinHtml(html: string): {
        token: string;
        nickname: string;
        ticket: string;
        userName: string;
      } | null {
        const dataMatch = html.match(/window\.wx\.commonData\s*=\s*\{([\s\S]*?)\};/);
        if (dataMatch) {
          const tokenMatch = dataMatch[1].match(/t:\s*["'](\d+)["']/);
          if (tokenMatch) {
            const nicknameMatch = dataMatch[1].match(/nick_name:\s*["']([^"']+)["']/);
            const ticketMatch = dataMatch[1].match(/ticket:\s*["']([^"']+)["']/);
            const userNameMatch = dataMatch[1].match(/user_name:\s*["']([^"']+)["']/);
            return {
              token: tokenMatch[1],
              nickname: nicknameMatch ? nicknameMatch[1] : "",
              ticket: ticketMatch ? ticketMatch[1] : "",
              userName: userNameMatch ? userNameMatch[1] : "",
            };
          }
        }
        const token = html.match(/"&token\s*=\s*([^"]+)"/)?.[1] || "";
        if (!token) return null;
        const nickname = html.match(/nick_name\s*:\s*"([^"]+)",/)?.[1] || "";
        const ticket = html.match(/ticket\s*:\s*"(\w+)",/)?.[1] || "";
        const userName = html.match(/user_name\s*:\s*"(\w+)",/)?.[1] || "";
        return { token, nickname: decodeURIComponent(nickname), ticket, userName };
      }

      // 等待页面 #body 就绪后优先解析当前页 HTML，再回退拉取首页
      await waitForBody(10000);
      await new Promise((resolve) => setTimeout(resolve, 1000));

      async function readInfo(): Promise<{ token: string; nickname: string; ticket: string; userName: string }> {
        const fromDocument = parseWeixinHtml(document.documentElement?.outerHTML || "");
        if (fromDocument) return fromDocument;

        const response = await fetch("https://mp.weixin.qq.com/");
        const html = await response.text();
        const fromFetch = parseWeixinHtml(html);
        if (!fromFetch) {
          throw new Error("无法获取微信公众号信息");
        }
        return fromFetch;
      }

      const { token, nickname, ticket, userName } = await readInfo();

      const articleData = data.data as ArticleData;

      // 获取图片尺寸和内容
      async function getImageInfo(url: string): Promise<{ width: number; height: number; blob: Blob }> {
        // 直接使用 fetch 获取图片
        const response = await fetch(url);
        if (!response.ok) {
          throw new Error("获取图片失败");
        }
        const blob = await response.blob();

        // 创建一个 URL 来获取图片尺寸
        return new Promise((resolve, reject) => {
          const img = new Image();
          const objectUrl = URL.createObjectURL(blob);

          img.onload = () => {
            resolve({
              width: img.width,
              height: img.height,
              blob,
            });
            URL.revokeObjectURL(objectUrl);
          };

          img.onerror = () => {
            URL.revokeObjectURL(objectUrl);
            reject(new Error("获取图片尺寸失败"));
          };

          img.src = objectUrl;
        });
      }

      // 计算图片裁剪配置
      function calculateCropConfig(ratio: number, width: number, height: number): CropConfig {
        let x1;
        let y1;
        let x2;
        let y2;
        let x1_abs;
        let y1_abs;
        let x2_abs;
        let y2_abs;

        if (width / height > ratio) {
          // 图片太宽,需要裁剪两边
          const targetWidth = height * ratio;
          const cropPercent = (width - targetWidth) / 2 / width;
          x1 = cropPercent;
          y1 = 0;
          x2 = 1 - cropPercent;
          y2 = 1;
          x1_abs = Math.round(x1 * width);
          y1_abs = Math.round(y1 * height);
          x2_abs = Math.round(x2 * width);
          y2_abs = Math.round(y2 * height);
        } else {
          // 图片太高,需要裁剪上下
          const targetHeight = width / ratio;
          const cropPercent = (height - targetHeight) / 2 / height;
          x1 = 0;
          y1 = cropPercent;
          x2 = 1;
          y2 = 1 - cropPercent;
          x1_abs = Math.round(x1 * width);
          y1_abs = Math.round(y1 * height);
          x2_abs = Math.round(x2 * width);
          y2_abs = Math.round(y2 * height);
        }

        const config = {
          x1,
          y1,
          x2,
          y2,
          x1_abs,
          y1_abs,
          x2_abs,
          y2_abs,
        };

        console.debug("calculateCropConfig config", ratio, config);
        return config;
      }

      // 上传图片
      async function uploadImage(file: { url: string }, scene = 8): Promise<WeixinUploadResult | null> {
        const formData = new FormData();

        // 获取文件blob
        const blob = await (await fetch(file.url)).blob();
        console.debug("uploadImage file", file, blob);

        // 构建表单数据
        formData.append("type", blob.type);
        formData.append("id", Date.now().toString());
        formData.append("name", `${Date.now()}.jpg`);
        formData.append("lastModifiedDate", new Date().toString());
        formData.append("size", blob.size.toString());
        formData.append("file", blob, `${Date.now()}.jpg`);

        // 构建URL参数
        const url = new URL("https://mp.weixin.qq.com/cgi-bin/filetransfer");
        const timestamp = Math.floor(Date.now() / 1000);
        const seq = Date.now().toString();

        url.searchParams.append("action", "upload_material");
        url.searchParams.append("f", "json");
        url.searchParams.append("scene", scene.toString());
        url.searchParams.append("writetype", "doublewrite");
        url.searchParams.append("groupid", "1");
        url.searchParams.append("ticket_id", userName);
        url.searchParams.append("ticket", ticket);
        url.searchParams.append("svr_time", timestamp.toString());
        url.searchParams.append("token", token);
        url.searchParams.append("lang", "zh_CN");
        url.searchParams.append("seq", seq);
        url.searchParams.append("t", Math.random().toString());

        console.debug("uploadImage url", url, url.toString());

        const response = await fetch(url.toString(), {
          method: "POST",
          body: formData,
        });

        const result = await response.json();
        console.debug("uploadImage res", result);

        if (result.base_resp.err_msg !== "ok") return null;

        return {
          fileId: Number.parseInt(result.content, 10),
          url: result.cdn_url,
        };
      }

      async function uploadImageBySource(sourceUrl: string): Promise<WeixinUploadResult | null> {
        const url = new URL("https://mp.weixin.qq.com/cgi-bin/uploadimg2cdn");
        url.searchParams.append("lang", "zh_CN");
        url.searchParams.append("token", token);
        url.searchParams.append("t", Math.random().toString());

        const formData = new FormData();
        formData.append("imgurl", sourceUrl);
        formData.append("t", "ajax-editor-upload-img");
        formData.append("token", token);
        formData.append("lang", "zh_CN");
        formData.append("f", "json");
        formData.append("ajax", "1");

        try {
          const response = await fetch(url.toString(), { method: "POST", body: formData });
          const result = await response.json();
          console.debug("uploadImageBySource res", result);
          if (result.errcode !== 0 || !result.url) return null;

          return {
            fileId: Number(result.file_id) || 0,
            url: result.url,
          };
        } catch (error) {
          console.debug("uploadImageBySource failed", error);
          return null;
        }
      }

      // 裁剪图片
      async function cropImage(image: WeixinUploadResult, cropConfigs: CropConfig[]): Promise<CropedImage[]> {
        const formData = new FormData();
        formData.append("imgurl", image.url);
        formData.append("size_count", cropConfigs.length.toString());

        cropConfigs.forEach((config, index) => {
          formData.append(`size${index}_x1`, config.x1.toString());
          formData.append(`size${index}_y1`, config.y1.toString());
          formData.append(`size${index}_x2`, config.x2.toString());
          formData.append(`size${index}_y2`, config.y2.toString());
        });

        formData.append("token", token);
        formData.append("lang", "zh_CN");
        formData.append("f", "json");
        formData.append("ajax", "1");

        const response = await fetch("https://mp.weixin.qq.com/cgi-bin/cropimage?action=crop_multi", {
          method: "POST",
          body: formData,
        });

        const result = await response.json();
        if (result.base_resp.err_msg !== "ok") return null;

        return result.result.map((item) => ({
          url: item.cdnurl,
          fileId: item.file_id,
          height: item.height,
          width: item.width,
        }));
      }

      // 创建文章
      async function createArticle(
        content: string,
        cropedImages: CropedImage[],
        shareImageInfo: ShareImageInfo[] = [],
        onError?: (msg: string) => void,
      ) {
        const formData = new FormData();

        // 基本信息
        formData.append("token", token);
        formData.append("lang", "zh_CN");
        formData.append("f", "json");
        formData.append("ajax", "1");
        formData.append("random", Math.random().toString());

        // 必要的参数
        formData.append("AppMsgId", "");
        formData.append("count", "1");
        formData.append("data_seq", "0");
        formData.append("operate_from", "Chrome");
        formData.append("isnew", "0");
        formData.append("ad_video_transition0", "");
        formData.append("can_reward0", "0");
        formData.append("related_video0", "");
        formData.append("is_video_recommend0", "-1");

        // 文章信息
        formData.append("title0", articleData.title || "");
        formData.append("author0", nickname || "");
        formData.append("writerid0", "0");
        formData.append("fileid0", "");
        formData.append("digest0", articleData.digest?.slice(0, 120) || "");
        formData.append("auto_gen_digest0", articleData.digest?.trim() ? "0" : "1");
        formData.append("content0", content || "");
        formData.append("sourceurl0", "");
        formData.append("need_open_comment0", "1");
        formData.append("only_fans_can_comment0", "0");

        // 封面图片配置
        const defaultImage = cropedImages.find((img) => img.ratio === "2.35:1" || img.ratio === "1:1")?.url || "";
        formData.append("cdn_url0", defaultImage);
        formData.append("cdn_235_1_url0", defaultImage);
        formData.append("cdn_16_9_url0", cropedImages.find((img) => img.ratio === "16:9")?.url || "");
        formData.append("cdn_3_4_url0", cropedImages.find((img) => img.ratio === "3:4")?.url || "");
        formData.append("cdn_1_1_url0", cropedImages.find((img) => img.ratio === "1:1")?.url || "");
        formData.append("cdn_url_back0", cropedImages.find((img) => img.ratio === "1:1")?.url || "");

        // 裁剪配置
        const cropList = [
          {
            ratio: "16_9",
            x1: 0,
            y1: 453,
            x2: 1178,
            y2: 1116,
            file_id: cropedImages.find((img) => img.ratio === "16:9")?.fileId,
          },
          {
            ratio: "1_1",
            x1: 0,
            y1: 195,
            x2: 1178,
            y2: 1374,
            file_id: cropedImages.find((img) => img.ratio === "1:1")?.fileId,
          },
          {
            ratio: "3_4",
            x1: 0,
            y1: 0,
            x2: 1177,
            y2: 1570,
            file_id: cropedImages.find((img) => img.ratio === "3:4")?.fileId,
          },
        ];

        const cropListPercent = [
          {
            ratio: "16_9",
            x1: 0,
            y1: 0.28897292993630574,
            x2: 1,
            y2: 0.7110270700636943,
            file_id: cropedImages.find((img) => img.ratio === "16:9")?.fileId,
          },
          {
            ratio: "1_1",
            x1: 0,
            y1: 0.12484076433121016,
            x2: 1,
            y2: 0.8751592356687898,
            file_id: cropedImages.find((img) => img.ratio === "1:1")?.fileId,
          },
          {
            ratio: "3_4",
            x1: 21222410865878727e-20,
            y1: 0,
            x2: 0.9997877758913412,
            y2: 1,
            file_id: cropedImages.find((img) => img.ratio === "3:4")?.fileId,
          },
        ];

        formData.append(
          "crop_list0",
          JSON.stringify({
            crop_list: cropList,
            crop_list_percent: cropListPercent,
          }),
        );

        // 其他必要参数
        formData.append("music_id0", "");
        formData.append("video_id0", "");
        formData.append("voteid0", "");
        formData.append("voteismlt0", "");
        formData.append("supervoteid0", "");
        formData.append("cardid0", "");
        formData.append("cardquantity0", "");
        formData.append("cardlimit0", "");
        formData.append("vid_type0", "");
        formData.append("show_cover_pic0", "0");
        formData.append("shortvideofileid0", "");
        formData.append("copyright_type0", "0");
        formData.append("releasefirst0", "");
        formData.append("platform0", "");
        formData.append("reprint_permit_type0", "");
        formData.append("allow_reprint0", "");
        formData.append("allow_reprint_modify0", "");
        formData.append("original_article_type0", "");
        formData.append("ori_white_list0", "");
        formData.append("free_content0", "");
        formData.append("fee0", "0");
        formData.append("ad_id0", "");
        formData.append("guide_words0", "");
        formData.append("is_share_copyright0", "0");
        formData.append("share_copyright_url0", "");
        formData.append("source_article_type0", "");
        formData.append("reprint_recommend_title0", "");
        formData.append("reprint_recommend_content0", "");
        formData.append("share_page_type0", shareImageInfo?.length > 0 ? "8" : "0");
        formData.append("share_imageinfo0", JSON.stringify({ list: shareImageInfo }));
        formData.append("share_video_id0", "");
        formData.append("dot0", "{}");
        formData.append("share_voice_id0", "");
        formData.append("insert_ad_mode0", "");
        formData.append("categories_list0", "[]");
        formData.append("compose_info0", '{"list":""}');

        const url = new URL("https://mp.weixin.qq.com/cgi-bin/operate_appmsg");
        url.searchParams.set("t", "ajax-response");
        url.searchParams.set("sub", "create");
        url.searchParams.set("type", "77");
        url.searchParams.set("token", token);
        url.searchParams.set("lang", "zh_CN");

        const response = await fetch(url.toString(), {
          method: "POST",
          body: formData,
        });

        const result = await response.json();
        if (!result?.appMsgId) {
          if (result?.base_resp?.err_msg) {
            if (onError) onError(result.base_resp.err_msg);
          }
          return null;
        }

        return result.appMsgId;
      }

      async function processContent(content: string, updateProgress: (msg: string) => void): Promise<string> {
        const parser = new DOMParser();
        const doc = parser.parseFromString(content, "text/html");
        const images = doc.getElementsByTagName("img");

        doc.querySelectorAll("a").forEach((link) => {
          const replacement = doc.createElement("span");
          replacement.innerHTML = link.innerHTML;
          link.replaceWith(replacement);
        });

        console.debug("images", images);

        for (let i = 0; i < images.length; i++) {
          updateProgress(`开始上传 ${i + 1}/${images.length} 张图片`);
          const img = images[i];
          const src = img.getAttribute("src");
          if (src) {
            console.debug("try replace ", src);
            const result = (await uploadImageBySource(src)) ?? (await uploadImage({ url: src }));
            if (result) {
              img.setAttribute("src", result.url);
            }
          }
        }

        return doc.body.innerHTML;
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
        正在同步文章到微信公众号...
      </div>
    `;
        shadow.appendChild(tip);

        console.log("herf", window.location.href);
        console.log("articleData", articleData);

        // 处理文章内容中的图片
        const updateProgress = (msg: string) => {
          const floatTip = tip.querySelector(".float-tip") as HTMLDivElement;
          if (floatTip) {
            floatTip.textContent = msg;
          }
        };

        const processedContent = await processContent(articleData.htmlContent, updateProgress);

        // 上传封面图片
        if (!articleData.cover) {
          throw new Error("需要封面图片");
        }

        // 获取图片信息
        const { width, height } = await getImageInfo(articleData.cover.url);

        const uploadResult = await uploadImage({ url: articleData.cover.url }, 8);
        if (!uploadResult) {
          throw new Error("封面图片上传失败");
        }

        // 裁剪封面图片
        const ratios = [16 / 9, 1, 3 / 4];
        const cropConfigs = ratios.map((ratio) => calculateCropConfig(ratio, width, height));

        const cropedImages = await cropImage(uploadResult, cropConfigs);
        if (!cropedImages) {
          throw new Error("封面图片裁剪失败");
        }

        // 为裁剪后的图片添加比例信息
        cropedImages.forEach((img, index) => {
          img.ratio = ["16:9", "1:1", "3:4"][index];
        });

        // 创建文章
        const appMsgId = await createArticle(processedContent, cropedImages, [], (msg) => {
          if (document.body.contains(host)) {
            const floatTip = tip.querySelector(".float-tip") as HTMLDivElement;
            floatTip.textContent = msg;
            floatTip.style.backgroundColor = "#dc2626";

            setTimeout(() => {
              document.body.removeChild(host);
            }, 3000);
          }
        });
        if (!appMsgId) {
          throw new Error("创建文章失败");
        }

        // 跳转到编辑页
        const editUrl = new URL("https://mp.weixin.qq.com/cgi-bin/appmsg");
        editUrl.searchParams.set("t", "media/appmsg_edit");
        editUrl.searchParams.set("action", "edit");
        editUrl.searchParams.set("type", "77");
        editUrl.searchParams.set("appmsgid", appMsgId);
        editUrl.searchParams.set("token", token);
        editUrl.searchParams.set("lang", "zh_CN");

        window.location.href = editUrl.toString();

        // 发布成功后更新提示
        (tip.querySelector(".float-tip") as HTMLDivElement).textContent = "文章同步成功！";

        // 3秒后移除提示
        setTimeout(() => {
          document.body.removeChild(host);
        }, 3000);
      } catch (error) {
        // 发生错误时更新提示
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
