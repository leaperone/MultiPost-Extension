export function getOnInstalledUrl(reason: string): string | null {
  return reason === "install" ? "https://multipost.app/on-install?source=extension_install" : null;
}
