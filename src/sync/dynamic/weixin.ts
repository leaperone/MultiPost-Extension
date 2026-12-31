import type { DynamicData, InjectorOutcome, SyncData } from "../common";

interface WeixinUploadResult {
  fileId: number;
  url: string;
  width?: number;
  height?: number;
}

export async function DynamicWeixin(data: SyncData): Promise<InjectorOutcome> {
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
      function waitForElementOptional(selector: string, timeout = 10000): Promise<Element | null> {
        return new Promise((resolve) => {
          const existing = document.querySelector(selector);
          if (existing) {
            resolve(existing);
            return;
          }
          const root = document.body || document.documentElement;
          if (!root) {
            resolve(null);
            return;
          }
          const observer = new MutationObserver(() => {
            const found = document.querySelector(selector);
            if (found) {
              clearTimeout(timer);
              observer.disconnect();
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

      function parseWeixinInfo(
        html: string,
      ): { token: string; nickname: string; ticket: string; userName: string } | null {
        const dataMatch = html.match(/window\.wx\.commonData\s*=\s*\{([\s\S]*?)\};/);
        if (!dataMatch) {
          const token = html.match(/"&token\s*=\s*([^"]+)"/)?.[1] || "";
          const nickname = html.match(/nick_name\s*:\s*"([^"]+)",/)?.[1] || "";
          if (!token) return null;
          return {
            token,
            nickname: decodeURIComponent(nickname),
            ticket: html.match(/ticket\s*:\s*"(\w+)",/)?.[1] || "",
            userName: html.match(/user_name\s*:\s*"(\w+)",/)?.[1] || "",
          };
        }

        const tokenMatch = dataMatch[1].match(/t:\s*["'](\d+)["']/);
        const nicknameMatch = dataMatch[1].match(/nick_name:\s*["']([^"']+)["']/);
        if (!tokenMatch) return null;

        return {
          token: tokenMatch[1],
          nickname: nicknameMatch ? nicknameMatch[1] : "",
          ticket: html.match(/ticket\s*:\s*"(\w+)",/)?.[1] || "",
          userName: html.match(/user_name\s*:\s*"(\w+)",/)?.[1] || "",
        };
      }

      // 参考脚本先等待 #body 并解析当前页 DOM，解析不到时回退到请求首页 HTML
      await waitForElementOptional("#body", 10000);
      await new Promise((resolve) => setTimeout(resolve, 1000));

      async function readInfo(): Promise<{ token: string; nickname: string; ticket: string; userName: string }> {
        const docHtml = document.documentElement?.outerHTML || "";
        const fromDom = docHtml ? parseWeixinInfo(docHtml) : null;
        if (fromDom) return fromDom;

        const response = await fetch("https://mp.weixin.qq.com/");
        const html = await response.text();
        const fromFetch = parseWeixinInfo(html);
        if (!fromFetch) {
          throw new Error("无法获取微信公众号信息或 token，请重新登录后重试");
        }
        return fromFetch;
      }

      const { token, ticket, userName } = await readInfo();
      const dynamicData = data.data as DynamicData;

      // 上传图片
      async function uploadImage(file: File): Promise<WeixinUploadResult | null> {
        const formData = new FormData();
        formData.append("type", file.type);
        formData.append("id", Date.now().toString());
        formData.append("name", `${Date.now()}.jpg`);
        formData.append("lastModifiedDate", new Date().toString());
        formData.append("size", file.size.toString());
        formData.append("file", file);

        const url = new URL("https://mp.weixin.qq.com/cgi-bin/filetransfer");
        url.searchParams.set("action", "upload_material");
        url.searchParams.set("f", "json");
        url.searchParams.set("scene", "5"); // 动态场景使用5
        url.searchParams.set("writetype", "doublewrite");
        url.searchParams.set("groupid", "1");
        url.searchParams.set("ticket_id", userName);
        url.searchParams.set("ticket", ticket);
        url.searchParams.set("svr_time", Math.floor(Date.now() / 1000).toString());
        url.searchParams.set("token", token);
        url.searchParams.set("lang", "zh_CN");
        url.searchParams.set("seq", Date.now().toString());
        url.searchParams.set("t", Math.random().toString());

        const response = await fetch(url.toString(), {
          method: "POST",
          body: formData,
        });

        const result = await response.json();
        if (result.base_resp.err_msg !== "ok") return null;

        return {
          fileId: Number.parseInt(result.content, 10),
          url: result.cdn_url,
        };
      }

      // 创建动态
      async function createDynamic(content: string, images: WeixinUploadResult[]) {
        const formData = new FormData();
        const title = dynamicData.title?.slice(0, 64) || content?.trim().split("\n")[0].slice(0, 64) || "";
        const normalizedContent = content.slice(0, 1000);

        // 基本信息
        formData.append("token", token);
        formData.append("lang", "zh_CN");
        formData.append("f", "json");
        formData.append("ajax", "1");
        formData.append("random", Math.random().toString());
        formData.append("AppMsgId", "");
        formData.append("count", "1");
        formData.append("data_seq", "0");
        formData.append("operate_from", "Chrome");
        formData.append("isnew", "0");
        formData.append("autosave_log", "true");
        formData.append("articlenum", "1");
        formData.append("pre_timesend_set", "0");
        formData.append("is_finder_video0", "0");
        formData.append("finder_draft_id0", "0");
        formData.append("applyori0", "0");
        formData.append("ad_video_transition0", "");
        formData.append("can_reward0", "0");
        formData.append("related_video0", "");
        formData.append("is_video_recommend0", "-1");
        formData.append("title0", title);
        formData.append("is_user_title0", "1");
        formData.append("author0", "");
        formData.append("writerid0", "0");
        formData.append("fileid0", "");
        formData.append("digest0", "");
        formData.append("auto_gen_digest0", "1");
        const tagSuffix = dynamicData.tags?.length ? ` ${dynamicData.tags.map((t) => `#${t}`).join(" ")}` : "";
        formData.append("content0", `${normalizedContent}${tagSuffix}`.slice(0, 1000));
        formData.append("sourceurl0", "");
        formData.append("need_open_comment0", "1");
        formData.append("only_fans_can_comment0", "0");
        formData.append("only_fans_days_can_comment0", "0");
        formData.append("reply_flag0", "2");
        formData.append("not_pay_can_comment0", "0");
        formData.append("auto_elect_comment0", "0");
        formData.append("auto_elect_reply0", "0");
        formData.append("open_fansmsg0", "0");

        // 图片信息
        const imageInfos = images.map((img) => ({
          url: img.url,
          file_id: img.fileId,
          height: img.height,
          width: img.width,
          theme_color: "rgb(187,166,135)",
          disable_theme: 0,
          disable_live: 0,
          cdn_url: img.url,
        }));

        formData.append("share_imageinfo0", JSON.stringify({ list: imageInfos }));
        formData.append("share_page_type0", images.length > 0 ? "8" : "0");

        // 其他必要参数
        formData.append("music_id0", "");
        formData.append("video_id0", "");
        formData.append("voteid0", "");
        formData.append("voteismlt0", "");
        formData.append("supervoteid0", "");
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
        formData.append("guide_words0", normalizedContent);
        formData.append("is_share_copyright0", "0");
        formData.append("share_copyright_url0", "");
        formData.append("source_article_type0", "");
        formData.append("reprint_recommend_title0", "");
        formData.append("reprint_recommend_content0", "");
        formData.append("share_video_id0", "");
        formData.append("dot0", "{}");
        formData.append("share_voice_id0", "");
        formData.append("insert_ad_mode0", "");
        formData.append("categories_list0", "[]");
        formData.append("compose_info0", '{"list":""}');
        formData.append("is_pay_subscribe0", "0");
        formData.append("pay_fee0", "");
        formData.append("pay_preview_percent0", "");
        formData.append("pay_desc0", "");
        formData.append("pay_album_info0", "");
        formData.append("appmsg_album_info0", '{"appmsg_album_infos":[]}');
        formData.append("open_keyword_ad0", "1");
        formData.append("audio_info0", "");
        formData.append("danmu_pub_type0_0", "0");
        formData.append("mp_video_info0", '{"list":[]}');
        formData.append("is_set_sync_to_finder0", "0");
        formData.append("sync_to_finder_cover0", "");
        formData.append("sync_to_finder_cover_source0", "");
        formData.append("import_to_finder0", "0");
        formData.append("import_from_finder_export_id0", "");
        formData.append("style_type0", "3");
        formData.append("sticker_info0", "{}");
        formData.append("new_pic_process0", "1");
        formData.append("disable_recommend0", "0");
        formData.append("claim_source_type0", "");
        formData.append("msg_index_id0", "");
        formData.append("convert_to_image_share_page0", "");
        formData.append("convert_from_image_share_page0", "");
        formData.append("multi_picture_cover0", "0");
        formData.append("is_auto_type_setting", "3");
        formData.append("save_type", "1");
        formData.append("isneedsave", "0");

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
        return result?.appMsgId;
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
        正在同步动态到微信公众号...
      </div>
    `;
        shadow.appendChild(tip);

        console.log("herf", window.location.href);

        // 上传图片
        const uploadedImages: WeixinUploadResult[] = [];
        let imageCount = 0;
        for (const fileData of dynamicData.images) {
          const file = await fetch(fileData.url).then((r) => r.blob());
          const fileType = fileData.type || file.type;
          if (!fileType.startsWith("image/")) continue;
          if (imageCount >= 20) break;
          imageCount += 1;
          const uploadResult = await uploadImage(new File([file], fileData.name, { type: fileType }));

          if (uploadResult) {
            // 获取图片实际尺寸
            const imageDimensions = await new Promise<{ width: number; height: number }>((resolve, reject) => {
              const img = new Image();
              const objectUrl = URL.createObjectURL(file);
              img.onload = () => {
                resolve({
                  width: img.width,
                  height: img.height,
                });
                URL.revokeObjectURL(objectUrl); // 清理URL对象
              };
              img.onerror = () => {
                URL.revokeObjectURL(objectUrl); // 清理URL对象
                reject(new Error("获取图片尺寸失败"));
              };
              img.src = objectUrl;
            });

            uploadedImages.push({ ...uploadResult, ...imageDimensions });
          }
        }

        // 创建动态
        const appMsgId = await createDynamic(dynamicData.content || "", uploadedImages);
        if (!appMsgId) {
          throw new Error("创建动态失败");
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
        (tip.querySelector(".float-tip") as HTMLDivElement).textContent = "动态同步成功！";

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

        console.error("发布动态失败:", error);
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
