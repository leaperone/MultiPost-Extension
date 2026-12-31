import { Checkbox, Link } from "@heroui/react";
import { Icon } from "@iconify/react";
import type { PlatformInfo, SyncData } from "~sync/common";
import ExtraInfoConfig from "./ExtraInfoConfig";

interface PlatformCheckboxProps {
  platformInfo: PlatformInfo;
  isSelected: boolean;
  isDisabled?: boolean;
  onChange: (key: string, isSelected: boolean) => void;
  syncData?: SyncData;
}

export default function PlatformCheckbox({
  platformInfo,
  isSelected,
  isDisabled,
  onChange,
  syncData,
}: PlatformCheckboxProps) {
  const profileUrl = platformInfo.accountInfo?.profileUrl || platformInfo.homeUrl;

  return (
    <div className="flex items-center gap-2 rounded-lg p-2 transition-colors duration-fast ease-standard hover:bg-default">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Checkbox
          isSelected={isSelected}
          isDisabled={isDisabled}
          onChange={(checked) => onChange(platformInfo.name, checked)}
          aria-label={platformInfo.platformName}>
          <Checkbox.Content className="flex items-center">
            <Checkbox.Control>
              <Checkbox.Indicator />
            </Checkbox.Control>
          </Checkbox.Content>
        </Checkbox>

        <div className="flex min-w-0 items-center gap-1.5">
          {platformInfo.iconifyIcon ? (
            <Icon icon={platformInfo.iconifyIcon} className="size-5 shrink-0" />
          ) : (
            platformInfo.faviconUrl && (
              <img
                src={platformInfo.faviconUrl}
                alt={platformInfo.platformName}
                width={20}
                height={20}
                className="size-5 shrink-0 rounded-sm"
              />
            )
          )}

          <div className="flex min-w-0 items-center gap-2">
            <Link
              href={platformInfo.homeUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-foreground transition-colors duration-fast ease-standard hover:text-accent">
              <span className="truncate text-sm font-medium">{platformInfo.platformName}</span>
            </Link>

            {platformInfo.accountInfo && (
              <div className="flex min-w-0 items-center gap-1">
                {platformInfo.accountInfo.avatarUrl && (
                  <img
                    src={platformInfo.accountInfo.avatarUrl}
                    alt={`${platformInfo.platformName}用户头像`}
                    width={18}
                    height={18}
                    className="size-[18px] shrink-0 rounded-full"
                  />
                )}
                <Link
                  href={profileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex max-w-[120px] items-center gap-1 truncate text-xs text-muted transition-colors duration-fast ease-standard hover:text-accent">
                  {platformInfo.accountInfo.username}
                </Link>
              </div>
            )}
          </div>
        </div>
      </div>

      <ExtraInfoConfig platformInfo={platformInfo} syncData={syncData} />
    </div>
  );
}
