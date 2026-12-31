import { Button, Input, Modal } from "@heroui/react";
import { Plus, Settings } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import { getExtraConfig, saveExtraConfig } from "~sync/extraconfig";

interface OkjikeConfig {
  selectedTopic: string;
  historyTopics: string[];
}

interface OkjikeProps {
  platformKey: string;
}

export default function DynamicOkjike({ platformKey }: OkjikeProps) {
  const [isOpen, setIsOpen] = useState(false);
  const [topics, setTopics] = useState<string[]>([]);
  const [selectedTopic, setSelectedTopic] = useState<string>("");
  const [newTopic, setNewTopic] = useState("");

  useEffect(() => {
    const loadConfig = async () => {
      const config = await getExtraConfig<OkjikeConfig>(platformKey);
      if (config) {
        if (config.historyTopics.length > 0) {
          setTopics(config.historyTopics);
        }
        if (config.selectedTopic) {
          setSelectedTopic(config.selectedTopic);
        }
      }
    };
    loadConfig();
  }, [platformKey]);

  const handleAddTopic = () => {
    if (newTopic.trim() && !topics.includes(newTopic.trim())) {
      setTopics([...topics, newTopic.trim()]);
      setNewTopic("");
    }
  };

  const handleSelectTopic = (topic: string) => {
    setSelectedTopic(topic === selectedTopic ? "" : topic);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      handleAddTopic();
    }
  };

  const handleSave = async () => {
    await saveExtraConfig<OkjikeConfig>(platformKey, {
      selectedTopic,
      historyTopics: topics,
    });
    setIsOpen(false);
  };

  return (
    <>
      <Button variant="ghost" size="sm" onPress={() => setIsOpen(true)}>
        <Settings className="size-4" />
        {selectedTopic || chrome.i18n.getMessage("extraConfigOkjikeSelectTopic")}
      </Button>

      <Modal.Backdrop isOpen={isOpen} onOpenChange={setIsOpen} variant="blur">
        <Modal.Container size="md" placement="center">
          <Modal.Dialog>
            <Modal.CloseTrigger aria-label={chrome.i18n.getMessage("extraConfigOkjikeCancel")} />
            <Modal.Header>
              <Modal.Heading>{chrome.i18n.getMessage("extraConfigOkjikeConfigureTopic")}</Modal.Heading>
            </Modal.Header>
            <Modal.Body>
              <div className="flex flex-col gap-4">
                <div className="flex items-center gap-2">
                  <Input
                    placeholder={chrome.i18n.getMessage("extraConfigOkjikeEnterTopicName")}
                    value={newTopic}
                    onChange={(e) => setNewTopic(e.target.value)}
                    onKeyDown={handleKeyDown}
                    className="flex-1"
                  />
                  <Button
                    variant="secondary"
                    size="sm"
                    onPress={handleAddTopic}
                    isDisabled={!newTopic.trim() || topics.includes(newTopic.trim())}>
                    <Plus className="size-4" />
                    {chrome.i18n.getMessage("extraConfigOkjikeAdd")}
                  </Button>
                </div>

                <div className="flex flex-wrap gap-2">
                  {topics.map((topic) => (
                    <Button
                      key={topic}
                      size="sm"
                      variant={topic === selectedTopic ? "primary" : "secondary"}
                      onPress={() => handleSelectTopic(topic)}
                      className="flex-none">
                      {topic}
                    </Button>
                  ))}
                </div>
              </div>
            </Modal.Body>
            <Modal.Footer>
              <Button variant="ghost" onPress={() => setIsOpen(false)}>
                {chrome.i18n.getMessage("extraConfigOkjikeCancel")}
              </Button>
              <Button variant="primary" onPress={handleSave}>
                {chrome.i18n.getMessage("extraConfigOkjikeSaveConfig")}
              </Button>
            </Modal.Footer>
          </Modal.Dialog>
        </Modal.Container>
      </Modal.Backdrop>
    </>
  );
}
