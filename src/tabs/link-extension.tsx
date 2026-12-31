import "~style.css";
import cssText from "data-text:~style.css";
import { Button } from "@heroui/react";
import { Storage } from "@plasmohq/storage";
import { CheckCircle2, Shield, ShieldAlert, XCircle } from "lucide-react";
import { useEffect, useState } from "react";
import { initErrorReporter } from "~observability/error-reporter";

initErrorReporter("page");

export function getShadowContainer() {
  return document.querySelector("#test-shadow").shadowRoot.querySelector("#plasmo-shadow-container");
}

export const getShadowHostId = () => "test-shadow";

export const getStyle = () => {
  const style = document.createElement("style");

  style.textContent = cssText;
  return style;
};

interface LinkExtensionParams {
  apiKey: string;
}

interface FeedbackState {
  type: "success" | "error";
  message: string;
}

const LinkExtension = () => {
  const [params, setParams] = useState<LinkExtensionParams | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const storage = new Storage({ area: "local" });

  useEffect(() => {
    document.title = `${chrome.i18n.getMessage("optionsTitle")} - MultiPost`;
    try {
      // 获取 hash 部分（移除开头的 #）
      const encodedParams = window.location.hash.substring(1);
      if (!encodedParams) {
        throw new Error("No parameters found");
      }

      // 解码 base64 并解析 JSON
      const decodedParams = JSON.parse(atob(encodedParams));
      setParams(decodedParams);
    } catch (error) {
      console.error("Error parsing parameters:", error);
      setParams({
        apiKey: "",
      });
    }
  }, []);

  const handleLinkExtension = async (confirm: boolean) => {
    if (!params?.apiKey) {
      setFeedback({
        type: "error",
        message: chrome.i18n.getMessage("linkExtensionError"),
      });
      setTimeout(() => {
        window.close();
      }, 3000);
      return;
    }

    setIsProcessing(true);
    try {
      if (confirm) {
        await storage.set("apiKey", params.apiKey);
        setFeedback({
          type: "success",
          message: chrome.i18n.getMessage("linkExtensionSuccess"),
        });
      } else {
        await storage.remove("apiKey");
        setFeedback({
          type: "error",
          message: chrome.i18n.getMessage("linkExtensionRejected"),
        });
      }

      chrome.runtime.sendMessage({
        type: "MULTIPOST_EXTENSION_LINK_EXTENSION_CONFIRM",
        confirm: confirm,
      });

      // 延迟关闭窗口
      setTimeout(() => {
        window.close();
      }, 3000);
    } catch (error) {
      console.error("Error handling trust domain:", error);
      setFeedback({
        type: "error",
        message: chrome.i18n.getMessage("linkExtensionProcessError"),
      });
    } finally {
      setIsProcessing(false);
    }
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-md p-6">
        <div className="flex flex-col gap-6 rounded-xl border bg-surface p-6">
          <div className="flex flex-col items-center justify-center gap-3">
            <img src={chrome.runtime.getURL("assets/icon.png")} alt="logo" className="size-16 rounded-xl" />
            <a
              href="https://multipost.app"
              target="_blank"
              className="inline-flex items-center text-foreground transition-colors duration-fast ease-standard hover:text-accent"
              rel="noreferrer">
              <h1 className="text-2xl font-semibold">{chrome.i18n.getMessage("optionsTitle")}</h1>
            </a>
          </div>

          <div className="flex items-center justify-center gap-2.5">
            <ShieldAlert className="size-5 shrink-0 text-warning-soft-foreground" />
            <h2 className="text-lg font-semibold text-foreground">{chrome.i18n.getMessage("linkExtensionTitle")}</h2>
          </div>

          {!feedback && (
            <div className="flex gap-3 pt-2">
              <Button
                variant="secondary"
                className="h-10 flex-1"
                onPress={() => handleLinkExtension(false)}
                isDisabled={isProcessing}>
                <XCircle className="size-4" />
                {chrome.i18n.getMessage("linkExtensionReject")}
              </Button>
              <Button
                isDisabled={isProcessing}
                variant="primary"
                className="h-10 flex-1"
                onPress={() => handleLinkExtension(true)}>
                <Shield className="size-4" />
                {chrome.i18n.getMessage("linkExtensionAllow")}
              </Button>
            </div>
          )}

          {feedback && (
            <div
              className={`animate-fade-in flex items-center justify-center rounded-lg border p-4 ${
                feedback.type === "success" ? "bg-default text-foreground" : "bg-danger/10 text-danger"
              }`}>
              <div className="flex items-center gap-2">
                {feedback.type === "success" ? (
                  <CheckCircle2 className="size-5 shrink-0 text-foreground" />
                ) : (
                  <XCircle className="size-5 shrink-0 text-danger" />
                )}
                <span className="text-sm font-medium">{feedback.message}</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};

export default LinkExtension;
