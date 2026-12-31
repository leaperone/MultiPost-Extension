import { Button } from "@heroui/react";
import { RefreshCw, X } from "lucide-react";
import type React from "react";
import { useEffect, useState } from "react";
import type { TabManagerMessage } from "~background/services/tabs";
import { openOptionsPageSafely } from "~utils/open-options";

function TabsManager() {
  const [tabGroup, setTabGroup] = useState<TabManagerMessage[]>([]);

  useEffect(() => {
    const interval = setInterval(() => {
      chrome.runtime.sendMessage({ type: "MULTIPOST_EXTENSION_TABS_MANAGER_REQUEST_TABS" }).then((data) => {
        setTabGroup(data);
      });
    }, 1000);
    return () => {
      clearInterval(interval);
    };
  }, []);

  const handleCloseTab = (tabId: number) => {
    chrome.tabs.remove(tabId, () => {
      setTabGroup((prevGroup) => {
        const updatedGroup = prevGroup.map((group) => ({
          ...group,
          tabs: group.tabs.filter((item) => item.tab.id !== tabId),
        }));
        // 过滤掉没有标签的组
        return updatedGroup.filter((group) => group.tabs.length > 0);
      });
    });
  };

  const handleSwitchTab = (tabId: number) => {
    chrome.tabs.update(tabId, { active: true });
  };

  const handleTabClick = (tabId: number) => {
    handleSwitchTab(tabId);
  };

  const handleTabMiddleClick = (e: React.MouseEvent<HTMLButtonElement>, tabId: number) => {
    if (e.button === 1) {
      e.preventDefault();
      handleCloseTab(tabId);
    }
  };

  const handleReloadTab = (tabGroup: TabManagerMessage, tabId: number) => {
    chrome.runtime.sendMessage({ type: "MULTIPOST_EXTENSION_REQUEST_PUBLISH_RELOAD", data: { tabId, tabGroup } });
  };

  // 过滤掉没有标签的组
  const nonEmptyGroups = tabGroup.filter((group) => group.tabs.length > 0);

  return (
    <div className="flex flex-col gap-6 p-2">
      {nonEmptyGroups.length > 0 ? (
        nonEmptyGroups.map((group, groupIndex) => (
          <div key={groupIndex} className="flex flex-col gap-2">
            <h3 className="text-base font-semibold text-foreground">
              {group.syncData.data.title || chrome.i18n.getMessage("sidepanelUntitledGroup", `${groupIndex + 1}`)}
            </h3>
            <ul className="flex flex-col gap-2">
              {group.tabs.map((tabItem) => (
                <li key={tabItem.tab.id} className="flex items-center gap-1.5">
                  <Button
                    isIconOnly
                    size="sm"
                    variant="ghost"
                    onPress={() => handleReloadTab(group, tabItem.tab.id)}
                    aria-label={chrome.i18n.getMessage("sidepanelReloadTab")}>
                    <RefreshCw className="size-4" />
                  </Button>
                  <Button
                    variant="secondary"
                    className="min-w-0 flex-1 justify-start gap-2 px-2.5 text-left"
                    onPress={() => handleTabClick(tabItem.tab.id)}
                    onMouseDown={(e) => handleTabMiddleClick(e, tabItem.tab.id)}>
                    {tabItem.tab.favIconUrl && (
                      <img
                        src={tabItem.tab.favIconUrl}
                        alt=""
                        className="size-4 shrink-0 rounded-xs"
                        onError={(e) => {
                          e.currentTarget.style.display = "none";
                        }}
                      />
                    )}
                    <span className="truncate">{tabItem.tab.title}</span>
                  </Button>
                  <Button
                    isIconOnly
                    size="sm"
                    variant="danger-soft"
                    onPress={() => handleCloseTab(tabItem.tab.id)}
                    aria-label={chrome.i18n.getMessage("sidepanelCloseTab")}>
                    <X className="size-4" />
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        ))
      ) : (
        <div className="flex flex-col items-center gap-4 rounded-xl bg-surface p-8 text-center">
          <p className="text-sm text-muted">{chrome.i18n.getMessage("sidepanelNoTabsMessage")}</p>
          <Button variant="primary" onPress={() => openOptionsPageSafely()}>
            {chrome.i18n.getMessage("sidepanelCreateNewTabButton")}
          </Button>
        </div>
      )}
    </div>
  );
}

export default TabsManager;
