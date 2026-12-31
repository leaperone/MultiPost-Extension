export type PublishTabStatus = "running" | "filled" | "needs_user" | "failed";

export interface PublishTabOutcome {
  status: "filled" | "needs_user" | "failed";
  error?: string;
}

export interface PublishRowState {
  tabId?: number;
  status: PublishTabStatus;
  error?: string;
}

export interface PublishTabOutcomeEnvelope {
  action?: string;
  tabId?: unknown;
  status?: unknown;
  error?: unknown;
}

export interface PublishTabOutcomeSender {
  tab?: { id?: number };
}

export function resolveOutcomeTabId(
  message: PublishTabOutcomeEnvelope | null | undefined,
  sender?: PublishTabOutcomeSender,
): number | undefined {
  if (typeof message?.tabId === "number") return message.tabId;
  if (typeof sender?.tab?.id === "number") return sender.tab.id;
  return undefined;
}

export function applyTabOutcomeMessage<T extends { tab: { id?: number }; status: PublishTabStatus; error?: string }>(
  rows: ReadonlyArray<T>,
  buffered: Map<number, PublishTabOutcome>,
  message: PublishTabOutcomeEnvelope | null | undefined,
  sender?: PublishTabOutcomeSender,
): T[] {
  if (
    message?.action !== "MULTIPOST_EXTENSION_PUBLISH_TAB_OUTCOME" ||
    (message.status !== "filled" && message.status !== "needs_user" && message.status !== "failed")
  ) {
    return rows as T[];
  }
  const tabId = resolveOutcomeTabId(message, sender);
  if (tabId === undefined) return rows as T[];
  const outcome: PublishTabOutcome = {
    status: message.status,
    error: typeof message.error === "string" ? message.error : undefined,
  };
  buffered.set(tabId, outcome);
  return rows.map((item) => (item.tab.id === tabId ? { ...item, status: outcome.status, error: outcome.error } : item));
}

export interface PublishRowsSummary {
  total: number;
  running: number;
  filled: number;
  needsUser: number;
  failed: number;
  done: number;
  progress: number;
  phase: "idle" | "running" | "all_filled" | "filled_needs_user" | "partial_failure";
  shouldAutoClose: boolean;
  autoClosePausedOnFailure: boolean;
  autoClosePausedOnNeedsUser: boolean;
}

export function getRunningElapsedMinutes(startedAt: number | undefined, nowMs: number): number | null {
  if (typeof startedAt !== "number" || !Number.isFinite(startedAt)) return null;
  const minutes = Math.floor((nowMs - startedAt) / 60_000);
  return minutes >= 1 ? minutes : null;
}

export function summarizePublishRows(rows: ReadonlyArray<Pick<PublishRowState, "status">>): PublishRowsSummary {
  const total = rows.length;
  let running = 0;
  let filled = 0;
  let needsUser = 0;
  let failed = 0;
  for (const row of rows) {
    if (row.status === "filled") {
      filled += 1;
    } else if (row.status === "needs_user") {
      filled += 1;
      needsUser += 1;
    } else if (row.status === "failed") {
      failed += 1;
    } else {
      running += 1;
    }
  }
  const done = filled + failed;
  const progress = total > 0 ? Math.round((done / total) * 100) : 0;
  const phase: PublishRowsSummary["phase"] =
    total === 0
      ? "idle"
      : running > 0
        ? "running"
        : failed > 0
          ? "partial_failure"
          : needsUser > 0
            ? "filled_needs_user"
            : "all_filled";
  const shouldAutoClose = total > 0 && running === 0 && failed === 0 && needsUser === 0;
  const autoClosePausedOnFailure = total > 0 && failed > 0;
  const autoClosePausedOnNeedsUser = total > 0 && failed === 0 && needsUser > 0;
  return {
    total,
    running,
    filled,
    needsUser,
    failed,
    done,
    progress,
    phase,
    shouldAutoClose,
    autoClosePausedOnFailure,
    autoClosePausedOnNeedsUser,
  };
}
