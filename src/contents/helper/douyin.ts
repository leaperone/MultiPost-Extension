let pendingCoverFiles: File[] | null = null;

function isDouyinArticlePage(): boolean {
  return (
    location.hostname === "creator.douyin.com" && location.pathname.startsWith("/creator-micro/content/post/article")
  );
}

function findCoverUploadTrigger(): HTMLElement | null {
  const spans = Array.from(document.querySelectorAll<HTMLElement>("span"));
  const directTrigger = spans.find((el) => (el.textContent || "").trim() === "点击上传封面图");
  if (directTrigger) return directTrigger;

  const cards = Array.from(document.querySelectorAll<HTMLElement>('div[class*="mycard-"]'));
  return cards.find((el) => (el.textContent || "").includes("点击上传封面图")) ?? null;
}

async function confirmCoverCropModal(): Promise<boolean> {
  const deadline = Date.now() + 12000;
  while (Date.now() < deadline) {
    const modal = Array.from(
      document.querySelectorAll<HTMLElement>(
        '[class*="modalContainer-"], [class*="modalOverlay-"], .semi-modal-content, [role="dialog"]',
      ),
    ).find((el) => (el.textContent || "").includes("编辑封面"));

    if (modal) {
      const doneButton = Array.from(modal.querySelectorAll<HTMLButtonElement>("button")).find(
        (btn) => (btn.textContent || "").trim() === "完成" && !btn.disabled,
      );
      if (doneButton) {
        await new Promise((resolve) => setTimeout(resolve, 1000));
        doneButton.click();
        return true;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, 300));
  }
  return false;
}

export function prepareDouyinArticleInput(input: HTMLInputElement): void {
  if (!isDouyinArticlePage()) return;
  const originalClick = input.click.bind(input);
  input.click = () => {
    const isImageFileInput = input.type === "file" && input.accept?.includes("image/");
    if (isImageFileInput && pendingCoverFiles && pendingCoverFiles.length > 0) {
      const filesToAttach = pendingCoverFiles;
      pendingCoverFiles = null;
      setTimeout(() => {
        const transfer = new DataTransfer();
        for (const file of filesToAttach) {
          transfer.items.add(file);
        }
        input.files = transfer.files;
        input.dispatchEvent(new Event("change", { bubbles: true }));
        input.dispatchEvent(new Event("input", { bubbles: true }));
      }, 0);
      return;
    }
    originalClick();
  };
}

export async function handleDouyinArticleCoverUpload(event: MessageEvent): Promise<void> {
  if (event.source !== window || !isDouyinArticlePage()) return;
  const files = Array.isArray(event.data?.files)
    ? event.data.files.filter((file: unknown): file is File => file instanceof File)
    : [];
  if (files.length === 0) return;

  pendingCoverFiles = files;
  try {
    for (let attempt = 0; attempt < 8; attempt++) {
      const trigger = findCoverUploadTrigger();
      if (trigger) {
        trigger.click();
        await new Promise((resolve) => setTimeout(resolve, 500));
        if (pendingCoverFiles === null) {
          await confirmCoverCropModal();
          return;
        }
      }
      await new Promise((resolve) => setTimeout(resolve, 800));
    }
  } finally {
    pendingCoverFiles = null;
  }
}
