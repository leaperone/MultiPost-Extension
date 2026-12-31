import { Button, Input, Modal, Spinner } from "@heroui/react";
import { CheckCircle2, Plus, Settings, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { getExtraConfig, saveExtraConfig } from "~sync/extraconfig";

interface WebhookConfig {
  urls: string[];
}

interface WebhookProps {
  platformKey: string;
}

const SUPPORTED_WEBHOOKS = {
  feishu: {
    hostname: "open.feishu.cn",
    docs: "https://open.feishu.cn/document/client-docs/bot-v3/add-custom-bot",
    name: chrome.i18n.getMessage("extraConfigWebhookFeishu"),
  },
  wecom: {
    hostname: "qyapi.weixin.qq.com",
    docs: "https://developer.work.weixin.qq.com/document/path/99110",
    name: chrome.i18n.getMessage("extraConfigWebhookWecom"),
  },
  dingtalk: {
    hostname: "oapi.dingtalk.com",
    docs: "https://open.dingtalk.com/document/orgapp/custom-robot-access",
    name: chrome.i18n.getMessage("extraConfigWebhookDingtalk"),
  },
};

const isValidUrl = (url: string): boolean => {
  try {
    const urlObj = new URL(url);
    const isSupported = Object.values(SUPPORTED_WEBHOOKS).some((webhook) => urlObj.hostname === webhook.hostname);
    return isSupported;
  } catch {
    return false;
  }
};

const getMessageBody = (url: string) => {
  const urlObj = new URL(url);
  const hostname = urlObj.hostname;

  if (hostname === "qyapi.weixin.qq.com" || hostname === "oapi.dingtalk.com") {
    return {
      msgtype: "text",
      text: {
        content: "Hello, World!",
      },
    };
  }

  if (hostname === "open.feishu.cn") {
    return {
      msg_type: "text",
      content: {
        text: "Hello, World!",
      },
    };
  }

  return null;
};

const sendMessageCheck = async (url: string): Promise<boolean> => {
  try {
    const messageBody = getMessageBody(url);
    if (!messageBody) {
      throw new Error(chrome.i18n.getMessage("extraConfigWebhookUnsupportedPlatform"));
    }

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

    return true;
  } catch (error) {
    console.error("Webhook test failed:", error);
    if (error instanceof Error) {
      alert(chrome.i18n.getMessage("extraConfigWebhookTestFailed", [error.message]));
    } else {
      alert(chrome.i18n.getMessage("extraConfigWebhookNetworkError"));
    }
    return false;
  }
};

export default function DynamicWebhook({ platformKey }: WebhookProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [urls, setUrls] = useState<string[]>([""]);
  const [checkingStates, setCheckingStates] = useState<Record<number, boolean>>({});
  const [urlStates, setUrlStates] = useState<Record<number, boolean>>({});

  useEffect(() => {
    const loadConfig = async () => {
      const config = await getExtraConfig<WebhookConfig>(platformKey);
      if (config && config.urls.length > 0) {
        setUrls(config.urls);
      }
    };
    if (isOpen) {
      loadConfig();
    }
  }, [platformKey, isOpen]);

  const handleUrlChange = (index: number, value: string) => {
    const newUrls = [...urls];
    newUrls[index] = value;
    setUrls(newUrls);
    setUrlStates((prev) => {
      const newStates = { ...prev };
      delete newStates[index];
      return newStates;
    });
  };

  const addUrl = () => {
    setUrls([...urls, ""]);
  };

  const removeUrl = (index: number) => {
    const newUrls = urls.filter((_, i) => i !== index);
    setUrls(newUrls.length > 0 ? newUrls : [""]);
    setUrlStates((prev) => {
      const newStates = { ...prev };
      delete newStates[index];
      return newStates;
    });
  };

  const checkUrl = async (index: number) => {
    const url = urls[index];
    if (!isValidUrl(url)) {
      alert(chrome.i18n.getMessage("extraConfigWebhookInvalidUrl"));
      return;
    }

    setCheckingStates((prev) => ({ ...prev, [index]: true }));
    try {
      const isValid = await sendMessageCheck(url);
      if (isValid) {
        alert(chrome.i18n.getMessage("extraConfigWebhookTestSuccess"));
      }
      setUrlStates((prev) => ({ ...prev, [index]: isValid }));
    } finally {
      setCheckingStates((prev) => {
        const newStates = { ...prev };
        delete newStates[index];
        return newStates;
      });
    }
  };

  const handleSave = async () => {
    const validUrls = urls.filter((url) => url.trim() !== "");

    const invalidUrls = validUrls.filter((url) => !isValidUrl(url));
    if (invalidUrls.length > 0) {
      alert(chrome.i18n.getMessage("extraConfigWebhookInvalidUrl"));
      return;
    }

    await saveExtraConfig<WebhookConfig>(platformKey, { urls: validUrls });
    setIsOpen(false);
  };

  return (
    <>
      <Button variant="ghost" size="sm" onPress={() => setIsOpen(true)}>
        <Settings className="size-4" />
        {chrome.i18n.getMessage("extraConfigWebhookConfigure")}
      </Button>
      <Modal.Backdrop isOpen={isOpen} onOpenChange={setIsOpen} variant="blur">
        <Modal.Container size="md" placement="center">
          <Modal.Dialog>
            <Modal.CloseTrigger aria-label={chrome.i18n.getMessage("extraConfigWebhookCancel")} />
            <Modal.Header>
              <Modal.Heading>{chrome.i18n.getMessage("extraConfigWebhookConfigure")}</Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              <div className="flex flex-col gap-4">
                <div className="flex flex-col gap-1.5 text-sm text-muted">
                  <p>{chrome.i18n.getMessage("extraConfigWebhookSupportedPlatforms")}</p>
                  <div className="flex flex-wrap gap-2">
                    {Object.values(SUPPORTED_WEBHOOKS).map((webhook) => (
                      <a
                        key={webhook.hostname}
                        href={webhook.docs}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-accent underline underline-offset-2 transition-colors duration-fast ease-standard hover:opacity-80">
                        {webhook.name}
                      </a>
                    ))}
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  {urls.map((url, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <Input
                        placeholder={chrome.i18n.getMessage("extraConfigWebhookEnterUrl")}
                        value={url}
                        onChange={(e) => handleUrlChange(index, e.target.value)}
                        className={`flex-1 ${urlStates[index] === false ? "ring-1 ring-danger" : ""}`}
                      />
                      <Button
                        variant="secondary"
                        size="sm"
                        isPending={Boolean(checkingStates[index])}
                        onPress={() => checkUrl(index)}
                        className="min-w-[80px]">
                        {checkingStates[index] ? (
                          <Spinner size="sm" />
                        ) : (
                          <>
                            <CheckCircle2 className="size-4" />
                            {chrome.i18n.getMessage("extraConfigWebhookTest")}
                          </>
                        )}
                      </Button>
                      <Button
                        isIconOnly
                        variant="ghost"
                        size="sm"
                        onPress={() => removeUrl(index)}
                        isDisabled={urls.length === 1}
                        aria-label="Remove Webhook">
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  ))}
                </div>
                <Button variant="secondary" size="sm" onPress={addUrl} className="self-start">
                  <Plus className="size-4" />
                  {chrome.i18n.getMessage("extraConfigWebhookAdd")}
                </Button>
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="ghost" onPress={() => setIsOpen(false)}>
                {chrome.i18n.getMessage("extraConfigWebhookCancel")}
              </Button>
              <Button variant="primary" onPress={handleSave}>
                {chrome.i18n.getMessage("extraConfigWebhookSaveConfig")}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
