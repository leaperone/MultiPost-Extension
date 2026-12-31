import { Button, Input, Modal } from "@heroui/react";
import { Plus, Settings, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { getExtraConfig, saveExtraConfig } from "~sync/extraconfig";

interface WordpressConfig {
  customInjectUrls: string[];
}

interface WordpressProps {
  platformKey: string;
}

// URL 验证函数
const isValidUrl = (url: string): boolean => {
  try {
    new URL(url);
    return true;
  } catch {
    return false;
  }
};

export default function ArticleWordpress({ platformKey }: WordpressProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [customInjectUrls, setCustomInjectUrls] = useState<string[]>([""]);
  const [urlStates, setUrlStates] = useState<Record<number, boolean>>({});

  useEffect(() => {
    const loadConfig = async () => {
      const config = await getExtraConfig<WordpressConfig>(platformKey);
      if (config && config.customInjectUrls.length > 0) {
        setCustomInjectUrls(config.customInjectUrls);
      }
    };
    if (isOpen) {
      loadConfig();
    }
  }, [platformKey, isOpen]);

  const handleUrlChange = (index: number, value: string) => {
    const newUrls = [...customInjectUrls];
    newUrls[index] = value;
    setCustomInjectUrls(newUrls);
    setUrlStates((prev) => {
      const newStates = { ...prev };
      delete newStates[index];
      return newStates;
    });
  };

  const addUrl = () => {
    setCustomInjectUrls([...customInjectUrls, ""]);
  };

  const removeUrl = (index: number) => {
    const newUrls = customInjectUrls.filter((_, i) => i !== index);
    setCustomInjectUrls(newUrls.length > 0 ? newUrls : [""]);
    setUrlStates((prev) => {
      const newStates = { ...prev };
      delete newStates[index];
      return newStates;
    });
  };

  const handleSave = async () => {
    const validUrls = customInjectUrls.filter((url) => url.trim() !== "");

    const invalidUrls = validUrls.filter((url) => !isValidUrl(url));
    if (invalidUrls.length > 0) {
      alert(chrome.i18n.getMessage("extraConfigWordpressInvalidUrl"));
      return;
    }

    await saveExtraConfig<WordpressConfig>(platformKey, { customInjectUrls: validUrls });
    setIsOpen(false);
  };

  return (
    <>
      <Button variant="ghost" size="sm" onPress={() => setIsOpen(true)}>
        <Settings className="size-4" />
        {chrome.i18n.getMessage("extraConfigWordpressConfigure")}
      </Button>
      <Modal.Backdrop isOpen={isOpen} onOpenChange={setIsOpen} variant="blur">
        <Modal.Container size="md" placement="center">
          <Modal.Dialog>
            <Modal.CloseTrigger aria-label={chrome.i18n.getMessage("extraConfigWordpressCancel")} />
            <Modal.Header>
              <Modal.Heading>{chrome.i18n.getMessage("extraConfigWordpressConfigure")}</Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-2">
                  {customInjectUrls.map((url, index) => (
                    <div key={index} className="flex items-center gap-2">
                      <Input
                        placeholder={chrome.i18n.getMessage("extraConfigWordpressEnterUrl")}
                        value={url}
                        onChange={(e) => handleUrlChange(index, e.target.value)}
                        className={`flex-1 ${urlStates[index] === false ? "ring-1 ring-danger" : ""}`}
                      />
                      <Button
                        isIconOnly
                        variant="ghost"
                        size="sm"
                        onPress={() => removeUrl(index)}
                        isDisabled={customInjectUrls.length === 1}
                        aria-label="Remove URL">
                        <Trash2 className="size-4" />
                      </Button>
                    </div>
                  ))}
                </div>
                <Button variant="secondary" size="sm" onPress={addUrl} className="self-start">
                  <Plus className="size-4" />
                  {chrome.i18n.getMessage("extraConfigWordpressAdd")}
                </Button>
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="ghost" onPress={() => setIsOpen(false)}>
                {chrome.i18n.getMessage("extraConfigWordpressCancel")}
              </Button>
              <Button variant="primary" onPress={handleSave}>
                {chrome.i18n.getMessage("extraConfigWordpressSaveConfig")}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
