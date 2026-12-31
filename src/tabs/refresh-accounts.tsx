import "~style.css";
import cssText from "data-text:~style.css";
import { Button, Switch } from "@heroui/react";
import { Storage } from "@plasmohq/storage";
import { CheckCircle2, ExternalLink, Loader2, RefreshCw, XCircle } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { initErrorReporter } from "~observability/error-reporter";
import { refreshAccountInfoMap, refreshAllAccountInfo } from "~sync/account";
import type { AccountInfo } from "~sync/common";

initErrorReporter("page");

const storage = new Storage({
  area: "local",
});
const AUTO_CLOSE_KEY = "refresh-accounts-auto-close";
const AUTO_CLOSE_DELAY = 3000; // 3 seconds

export function getShadowContainer() {
  return document.querySelector("#test-shadow").shadowRoot.querySelector("#plasmo-shadow-container");
}

export const getShadowHostId = () => "test-shadow";

export const getStyle = () => {
  const style = document.createElement("style");
  style.textContent = cssText;
  return style;
};

interface AccountState {
  isLoading: boolean;
  error: string | null;
  accounts: Record<string, AccountInfo>;
  errors: Record<string, string>;
}

const RefreshAccounts = () => {
  const [state, setState] = useState<AccountState>({
    isLoading: true,
    error: null,
    accounts: {},
    errors: {},
  });
  const [autoClose, setAutoClose] = useState(true);
  const autoCloseTimerRef = useRef<number | undefined>(undefined);

  const refreshAccounts = useCallback(async () => {
    setState((prev) => ({ ...prev, isLoading: true, error: null }));
    try {
      const result = await refreshAllAccountInfo();
      setState({
        isLoading: false,
        error: null,
        accounts: result.accounts,
        errors: result.errors,
      });

      // 清除之前的定时器
      if (autoCloseTimerRef.current) {
        clearTimeout(autoCloseTimerRef.current);
      }

      // 如果启用了自动关闭，且有账号信息，延迟关闭窗口
      if (autoClose && Object.keys(result.accounts).length > 0) {
        autoCloseTimerRef.current = window.setTimeout(() => {
          window.close();
        }, AUTO_CLOSE_DELAY);
      }
    } catch (error) {
      setState({
        isLoading: false,
        error: error.message || chrome.i18n.getMessage("refreshAccountsError"),
        accounts: {},
        errors: {},
      });
    }
  }, []);

  const handleAutoCloseChange = async (checked: boolean) => {
    // 切换 autoClose 时清除之前的定时器
    if (autoCloseTimerRef.current) {
      clearTimeout(autoCloseTimerRef.current);
    }
    setAutoClose(checked);
    await storage.set(AUTO_CLOSE_KEY, String(checked));

    // 如果开启了自动关闭，且当前有账号信息，立即启动新的定时器
    if (checked && Object.keys(state.accounts).length > 0) {
      autoCloseTimerRef.current = window.setTimeout(() => {
        window.close();
      }, AUTO_CLOSE_DELAY);
    }
  };

  // 组件卸载时清除定时器
  useEffect(() => {
    return () => {
      if (autoCloseTimerRef.current) {
        clearTimeout(autoCloseTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    document.title = `${chrome.i18n.getMessage("refreshAccountsTitle")} - MultiPost`;
    refreshAccounts();
  }, [refreshAccounts]);

  useEffect(() => {
    storage.get(AUTO_CLOSE_KEY).then((value) => {
      setAutoClose(value === undefined ? true : value === "true");
    });
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-2xl p-6">
        <div className="flex flex-col gap-6 rounded-xl border bg-surface p-6">
          <div className="flex flex-col items-center justify-center gap-3">
            <img src={chrome.runtime.getURL("assets/icon.png")} alt="logo" className="size-16 rounded-xl" />
            <a
              href="https://multipost.app"
              target="_blank"
              className="inline-flex items-center text-foreground transition-colors duration-fast ease-standard hover:text-accent"
              rel="noreferrer">
              <h1 className="text-2xl font-semibold">{chrome.i18n.getMessage("refreshAccountsTitle")}</h1>
            </a>
          </div>

          {/* 刷新按钮和自动关闭设置 */}
          <div className="flex items-center justify-between gap-4">
            <Button variant="secondary" className="h-10" onPress={refreshAccounts} isDisabled={state.isLoading}>
              <RefreshCw className={`size-4 ${state.isLoading ? "animate-spin motion-reduce:animate-none" : ""}`} />
              {chrome.i18n.getMessage("refreshAccountsButton")}
            </Button>

            <Switch isSelected={autoClose} onChange={handleAutoCloseChange} size="sm">
              <Switch.Content className="flex items-center gap-2">
                <Switch.Control>
                  <Switch.Thumb />
                </Switch.Control>
                <span className="text-sm text-muted">{chrome.i18n.getMessage("refreshAccountsAutoClose")}</span>
              </Switch.Content>
            </Switch>
          </div>

          {/* 加载状态 */}
          {state.isLoading && (
            <div className="flex items-center justify-center gap-2 p-4">
              <Loader2 className="size-5 animate-spin text-accent motion-reduce:animate-none" />
              <span className="text-sm text-muted">{chrome.i18n.getMessage("refreshAccountsLoading")}</span>
            </div>
          )}

          {/* 错误状态 */}
          {state.error && (
            <div className="flex items-center justify-center gap-2 rounded-lg bg-danger/10 p-4 text-danger">
              <XCircle className="size-5 shrink-0" />
              <span className="text-sm">{state.error}</span>
            </div>
          )}

          {/* 账户列表 */}
          {!state.isLoading && !state.error && (
            <div className="flex flex-col gap-3">
              {Object.entries(refreshAccountInfoMap).map(([platform, info]) => {
                const account = state.accounts[platform];
                const error = state.errors[platform];

                return (
                  <div key={platform} className="flex items-center justify-between gap-4 rounded-xl bg-default p-4">
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      <img
                        src={account?.avatarUrl || info.faviconUrl}
                        alt={info.platformName}
                        className={`size-10 shrink-0 ${account?.avatarUrl ? "rounded-full" : "rounded-md"}`}
                      />
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0">
                            <div className="truncate font-medium text-foreground">
                              {account?.username || chrome.i18n.getMessage("optionsNotLoggedIn")}
                            </div>
                            <div className="text-xs text-muted">{info.platformName}</div>
                          </div>
                          <a
                            href={info.homeUrl}
                            target="_blank"
                            className="shrink-0 text-muted transition-colors duration-fast ease-standard hover:text-foreground"
                            aria-label={info.platformName}
                            rel="noreferrer">
                            <ExternalLink className="size-4" />
                          </a>
                        </div>
                        {error && <div className="mt-1 text-xs text-danger">{error}</div>}
                      </div>
                    </div>
                    {account ? (
                      <CheckCircle2 className="size-5 shrink-0 text-foreground" />
                    ) : (
                      <XCircle className="size-5 shrink-0 text-danger" />
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {/* 无账户状态 */}
          {!state.isLoading &&
            !state.error &&
            Object.keys(state.accounts).length === 0 &&
            Object.keys(state.errors).length === 0 && (
              <div className="flex flex-col items-center justify-center p-8 text-center">
                <div className="text-sm text-muted">{chrome.i18n.getMessage("refreshAccountsNoAccounts")}</div>
              </div>
            )}
        </div>
      </div>
    </div>
  );
};

export default RefreshAccounts;
