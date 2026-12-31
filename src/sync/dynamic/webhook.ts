import type { DynamicData, InjectorOutcome, SyncData } from "../common";

interface WebhookConfig {
  urls: string[];
}

// 优先发布图文
export async function DynamicWebhook(data: SyncData): Promise<InjectorOutcome> {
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
      console.log("DynamicWebhook", data);
      const extraConfig = data.platforms.find((platform) => platform.name === "DYNAMIC_WEBHOOK")
        ?.extraConfig as WebhookConfig;

      // 创建浮动提示
      function createFloatingTip() {
        const host = document.createElement("div");
        const tip = document.createElement("div");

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
      正在发布内容到 Webhook...
    </div>
  `;
        shadow.appendChild(tip);

        return {
          host,
          updateMessage: (message: string) => {
            const tipElement = shadow.querySelector(".float-tip");
            if (tipElement) {
              tipElement.textContent = message;
            }
          },
          remove: () => {
            setTimeout(() => {
              document.body.removeChild(host);
            }, 3000);
          },
        };
      }

      const floatingTip = createFloatingTip();

      const getMessageBody = (url: string, content: string) => {
        const urlObj = new URL(url);
        const hostname = urlObj.hostname;

        if (hostname === "qyapi.weixin.qq.com" || hostname === "oapi.dingtalk.com") {
          return {
            msgtype: "text",
            text: {
              content: content,
            },
          };
        }

        // 默认消息格式
        return {
          msg_type: "text",
          content: {
            text: content,
          },
        };
      };

      const sendMessageCheck = async (url: string, content: string): Promise<boolean> => {
        try {
          const messageBody = getMessageBody(url, content);
          const response = await fetch(url, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
            },
            body: JSON.stringify(messageBody),
          });

          if (!response.ok) {
            throw new Error(`HTTP error! status: ${response.status}`);
          }

          const hostname = new URL(url).hostname;
          if (hostname === "open.feishu.cn") {
            const payload = (await response.json().catch(() => null)) as { code?: unknown } | null;
            return payload?.code === 0;
          }
          if (hostname === "qyapi.weixin.qq.com" || hostname === "oapi.dingtalk.com") {
            const payload = (await response.json().catch(() => null)) as { errcode?: unknown } | null;
            return payload?.errcode === 0;
          }

          return true;
        } catch (error) {
          console.error("Webhook test failed:", error);
          return false;
        }
      };

      let successCount = 0;
      for (const url of extraConfig.urls) {
        const dynamicData = data.data as DynamicData;
        const content = dynamicData.title ? `${dynamicData.title}\n${dynamicData.content}` : dynamicData.content;
        const isValid = await sendMessageCheck(url, content);
        if (isValid) {
          successCount++;
          console.log("Webhook成功:", url);
          floatingTip.updateMessage(`已成功发布到 ${successCount}/${extraConfig.urls.length} 个 Webhook`);
        }
      }

      if (successCount === extraConfig.urls.length) {
        floatingTip.updateMessage("所有 Webhook 发布成功！");
      } else {
        floatingTip.updateMessage(`部分 Webhook 发布失败，成功 ${successCount}/${extraConfig.urls.length}`);
      }
      floatingTip.remove();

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
