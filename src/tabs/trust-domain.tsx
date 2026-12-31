import "~style.css";
import cssText from "data-text:~style.css";
import { Button, Checkbox } from "@heroui/react";
import { Storage } from "@plasmohq/storage";
import { CheckCircle2, Globe, Shield, ShieldAlert, XCircle } from "lucide-react";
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

interface TrustDomainParams {
  action: string;
  origin: string;
}

interface FeedbackState {
  type: "success" | "error";
  message: string;
}

const TrustDomain = () => {
  const [params, setParams] = useState<TrustDomainParams | null>(null);
  const [isProcessing, setIsProcessing] = useState(false);
  const [feedback, setFeedback] = useState<FeedbackState | null>(null);
  const [isConfirmed, setIsConfirmed] = useState(false);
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
        action: "",
        origin: "",
      });
    }
  }, []);

  const handleTrustDomain = async (trust: boolean) => {
    if (!params?.origin) return;

    setIsProcessing(true);
    try {
      const trustedDomains = (await storage.get<Array<{ id: string; domain: string }>>("trustedDomains")) || [];

      if (trust) {
        // 检查域名是否已存在
        const domainExists = trustedDomains.some(({ domain }) => domain === params.origin);
        if (!domainExists) {
          trustedDomains.push({
            id: crypto.randomUUID(),
            domain: params.origin,
          });
          await storage.set("trustedDomains", trustedDomains);
        }
        setFeedback({
          type: "success",
          message: chrome.i18n.getMessage("settingsTrustedDomainsAdded") || "已添加到信任域名列表",
        });
      } else {
        setFeedback({
          type: "error",
          message: chrome.i18n.getMessage("settingsTrustedDomainsRejected") || "已拒绝此域名请求",
        });
      }
      chrome.runtime.sendMessage({
        type: "MULTIPOST_EXTENSION_TRUST_DOMAIN_CONFIRM",
        origin: params.origin,
        trusted: trust,
        status: trust ? "confirm" : "cancel",
      });

      // 延迟关闭窗口
      setTimeout(() => {
        window.close();
      }, 3000);
    } catch (error) {
      console.error("Error handling trust domain:", error);
      setFeedback({
        type: "error",
        message: chrome.i18n.getMessage("settingsTrustedDomainsError") || "处理请求时发生错误",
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
            <h2 className="text-lg font-semibold text-foreground">
              {chrome.i18n.getMessage("settingsTrustedDomains")}
            </h2>
          </div>

          {params && (
            <div className="flex flex-col gap-4">
              <div className="rounded-xl bg-default p-4">
                <div className="flex items-start gap-3">
                  <Globe className="mt-0.5 size-5 shrink-0 text-muted" />
                  <div className="flex min-w-0 flex-col gap-1">
                    <div className="text-xs font-medium text-muted">
                      {chrome.i18n.getMessage("settingsTrustedDomainsOrigin")}
                    </div>
                    <div className="break-all text-base font-medium text-foreground">{params.origin}</div>
                  </div>
                </div>
              </div>

              <div className="rounded-xl bg-warning-soft p-4">
                <div className="flex items-start gap-3">
                  <Shield className="mt-0.5 size-5 shrink-0 text-warning-soft-foreground" />
                  <div className="flex flex-col gap-3">
                    <div className="flex flex-col gap-1">
                      <div className="text-sm font-medium text-warning-soft-foreground">
                        {chrome.i18n.getMessage("settingsTrustedDomainsSafetyTip")}
                      </div>
                      <div className="text-sm text-foreground">
                        {chrome.i18n.getMessage("settingsTrustedDomainsConfirm")}
                      </div>
                    </div>
                    <ul className="ml-4 flex list-disc flex-col gap-1.5 text-sm text-muted">
                      <li>{chrome.i18n.getMessage("settingsTrustedDomainsAllowPublish")}</li>
                      <li>{chrome.i18n.getMessage("settingsTrustedDomainsAllowAPI")}</li>
                      <li>
                        {chrome.i18n.getMessage("settingsTrustedDomainsCancel")}
                        &nbsp;
                        <a
                          href={chrome.runtime.getURL("options.html#tab=settings")}
                          target="_blank"
                          className="text-accent underline underline-offset-2 transition-colors duration-fast ease-standard hover:opacity-80"
                          rel="noreferrer">
                          {chrome.i18n.getMessage("gSettings")}
                        </a>
                      </li>
                    </ul>
                    <div className="flex items-center gap-2 pt-1 text-xs text-muted">
                      <Globe className="size-4 shrink-0 text-warning-soft-foreground" />
                      <span>
                        {chrome.i18n.getMessage("settingsTrustedDomainsOnlyAllow")} {params?.origin}
                      </span>
                    </div>
                  </div>
                </div>
              </div>

              {!feedback && (
                <>
                  <div className="rounded-xl bg-surface-secondary p-3.5">
                    <Checkbox isSelected={isConfirmed} onChange={setIsConfirmed}>
                      <Checkbox.Content className="flex items-start gap-2.5">
                        <Checkbox.Control className="mt-0.5 shrink-0">
                          <Checkbox.Indicator />
                        </Checkbox.Control>
                        <span className="text-sm text-foreground">
                          {chrome.i18n.getMessage("settingsTrustedDomainsConfirmText")}
                        </span>
                      </Checkbox.Content>
                    </Checkbox>
                  </div>

                  <div className="flex gap-3 pt-1">
                    <Button
                      variant="secondary"
                      className="h-10 flex-1"
                      onPress={() => handleTrustDomain(false)}
                      isDisabled={isProcessing}>
                      <XCircle className="size-4" />
                      {chrome.i18n.getMessage("settingsTrustedDomainsReject")}
                    </Button>
                    <Button
                      isDisabled={isProcessing || !isConfirmed}
                      variant="primary"
                      className="h-10 flex-1"
                      onPress={() => handleTrustDomain(true)}>
                      <Shield className="size-4" />
                      {chrome.i18n.getMessage("settingsTrustedDomainsAllow")}
                    </Button>
                  </div>
                </>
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
          )}
        </div>
      </div>
    </div>
  );
};

export default TrustDomain;
