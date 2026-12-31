import {
  BrowserClient,
  type Breadcrumb,
  type ErrorEvent,
  Scope,
  defaultStackParser,
  getDefaultIntegrations,
  makeFetchTransport,
} from '@sentry/browser';

export interface ErrorReportContext {
  where: string;
  platform?: string;
  extra?: Record<string, unknown>;
}

export const SENSITIVE_KEY_PATTERN = /token|ticket|api[-_]?key|cookie|authorization|password|secret/i;
const URL_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;
const INLINE_URL_PATTERN = /[a-z][a-z0-9+.-]*:\/\/[^\s"'<>)\]]+/gi;
const MAX_SCRUB_MESSAGE_LENGTH = 4096;
const INLINE_KV_PATTERN =
  /(["']?)([a-z0-9_.-]{1,64})\1(\s*[:=]\s*)(?:Bearer\s+[^\s,;'"}\]]+|"[^"]*"|'[^']*'|[^\s,;'"}\]]+)/gi;
const URL_FIELD_KEYS = new Set(['url', 'from', 'to', 'href', 'endpoint', 'referrer']);
const MAX_SCRUB_DEPTH = 6;

const SKIPPED_DEFAULT_INTEGRATIONS = new Set(['BrowserApiErrors', 'Breadcrumbs', 'GlobalHandlers']);

let initialized = false;
let activeClient: BrowserClient | null = null;
let baseScope: Scope | null = null;

export function stripUrlQueryAndFragment(input: string): string {
  if (!input) return input;
  if (URL_SCHEME_PATTERN.test(input)) {
    try {
      const parsed = new URL(input);
      parsed.search = '';
      parsed.hash = '';
      return parsed.toString();
    } catch {
      return input.replace(/[?#][\s\S]*$/, '');
    }
  }
  return input.replace(/[?#][\s\S]*$/, '');
}

export function scrubValue(value: unknown, depth = 0, seen = new WeakSet<object>()): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') {
    return URL_SCHEME_PATTERN.test(value) ? stripUrlQueryAndFragment(value) : value;
  }
  if (typeof value !== 'object') return value;
  if (depth >= MAX_SCRUB_DEPTH) return '[MaxDepth]';
  if (seen.has(value)) return '[Circular]';
  seen.add(value);

  if (Array.isArray(value)) {
    return value.map((item) => scrubValue(item, depth + 1, seen));
  }

  const record = value as Record<string, unknown>;
  const scrubbed: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(record)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      scrubbed[key] = '[REDACTED]';
    } else if (URL_FIELD_KEYS.has(key.toLowerCase()) && typeof entry === 'string') {
      scrubbed[key] = stripUrlQueryAndFragment(entry);
    } else {
      scrubbed[key] = scrubValue(entry, depth + 1, seen);
    }
  }
  return scrubbed;
}

export function scrubMessageText(input: string): string {
  if (!input) return input;
  const bounded = input.length > MAX_SCRUB_MESSAGE_LENGTH ? input.slice(0, MAX_SCRUB_MESSAGE_LENGTH) : input;
  const withoutUrlSecrets = bounded.replace(INLINE_URL_PATTERN, (match) => stripUrlQueryAndFragment(match));
  return withoutUrlSecrets.replace(INLINE_KV_PATTERN, (match, quote: string, key: string, sep: string) =>
    SENSITIVE_KEY_PATTERN.test(key) ? `${quote}${key}${quote}${sep}[REDACTED]` : match,
  );
}

export function scrubSentryBreadcrumb<T extends Breadcrumb>(breadcrumb: T): T {
  if (!breadcrumb) return breadcrumb;
  const next = { ...breadcrumb };
  if (typeof next.message === 'string') {
    next.message = scrubMessageText(next.message);
  }
  if (next.data && typeof next.data === 'object') {
    next.data = scrubValue(next.data) as Record<string, unknown>;
  }
  return next;
}

export function scrubSentryEvent<T extends ErrorEvent>(event: T): T {
  if (!event) return event;
  const next: ErrorEvent = { ...event };

  if (typeof next.message === 'string') {
    next.message = scrubMessageText(next.message);
  }
  if (next.logentry && typeof next.logentry.message === 'string') {
    next.logentry = {
      ...next.logentry,
      message: scrubMessageText(next.logentry.message),
    };
  }
  if (next.extra && typeof next.extra === 'object') {
    next.extra = scrubValue(next.extra) as Record<string, unknown>;
  }
  if (next.contexts && typeof next.contexts === 'object') {
    next.contexts = scrubValue(next.contexts) as ErrorEvent['contexts'];
  }
  if (next.tags && typeof next.tags === 'object') {
    const cleanTags: Record<string, string | number | boolean> = {};
    for (const [key, value] of Object.entries(next.tags)) {
      if (SENSITIVE_KEY_PATTERN.test(key)) {
        cleanTags[key] = '[REDACTED]';
      } else if (typeof value === 'string' && URL_SCHEME_PATTERN.test(value)) {
        cleanTags[key] = stripUrlQueryAndFragment(value);
      } else if (value !== undefined && value !== null) {
        cleanTags[key] = value as string | number | boolean;
      }
    }
    next.tags = cleanTags;
  }
  if (next.request) {
    const cleanRequest = { ...next.request };
    if (typeof cleanRequest.url === 'string') {
      cleanRequest.url = stripUrlQueryAndFragment(cleanRequest.url);
    }
    if (cleanRequest.headers && typeof cleanRequest.headers === 'object') {
      cleanRequest.headers = scrubValue(cleanRequest.headers) as Record<string, string>;
    }
    if ('query_string' in cleanRequest) {
      delete cleanRequest.query_string;
    }
    if ('cookies' in cleanRequest) {
      delete cleanRequest.cookies;
    }
    next.request = cleanRequest;
  }
  if (Array.isArray(next.breadcrumbs)) {
    next.breadcrumbs = next.breadcrumbs.map((crumb) => scrubSentryBreadcrumb(crumb));
  }
  if (Array.isArray(next.exception?.values)) {
    next.exception = {
      ...next.exception,
      values: next.exception.values.map((ex) => ({
        ...ex,
        ...(typeof ex.value === 'string' ? { value: scrubMessageText(ex.value) } : {}),
        ...(ex.stacktrace?.frames
          ? {
              stacktrace: {
                ...ex.stacktrace,
                frames: ex.stacktrace.frames.map((frame) => ({
                  ...frame,
                  ...(typeof frame.filename === 'string' && URL_SCHEME_PATTERN.test(frame.filename)
                    ? { filename: stripUrlQueryAndFragment(frame.filename) }
                    : {}),
                  ...(typeof frame.abs_path === 'string' && URL_SCHEME_PATTERN.test(frame.abs_path)
                    ? { abs_path: stripUrlQueryAndFragment(frame.abs_path) }
                    : {}),
                })),
              },
            }
          : {}),
      })),
    };
  }
  return next as T;
}

function detectBrowserFamily(): string {
  try {
    if (typeof navigator === 'undefined') return 'unknown';
    const uaData = (navigator as Navigator & { userAgentData?: { brands?: Array<{ brand: string }> } }).userAgentData;
    const brands = uaData?.brands ?? [];
    if (brands.some((item) => /edge/i.test(item.brand))) return 'edge';
    if (brands.some((item) => /chrome/i.test(item.brand) && !/chromium/i.test(item.brand))) return 'chrome';
    const ua = navigator.userAgent || '';
    if (/Edg\//u.test(ua)) return 'edge';
    if (/Chrome\//u.test(ua)) return 'chrome';
    if (/Firefox\//u.test(ua)) return 'firefox';
  } catch {
    /* ignore */
  }
  return 'unknown';
}

function getExtensionVersion(): string {
  try {
    if (typeof chrome !== 'undefined' && chrome.runtime?.getManifest) {
      return chrome.runtime.getManifest().version || 'unknown';
    }
  } catch {
    /* ignore */
  }
  return 'unknown';
}

function getExtensionEdition(): 'professional' | 'community' {
  try {
    if (process.env.PLASMO_PUBLIC_EDITION === 'professional') return 'professional';
  } catch {
    /* ignore */
  }
  return 'community';
}

export function initErrorReporter(context: 'background' | 'page'): void {
  if (initialized) return;
  initialized = true;

  try {
    const dsn = typeof process !== 'undefined' ? process.env.PLASMO_PUBLIC_SENTRY_DSN?.trim() : '';
    if (!dsn) return;

    const integrations = getDefaultIntegrations({}).filter(
      (integration) => !SKIPPED_DEFAULT_INTEGRATIONS.has(integration.name),
    );

    const client = new BrowserClient({
      dsn,
      transport: makeFetchTransport,
      stackParser: defaultStackParser,
      integrations,
      release: `multipost-extension@${getExtensionVersion()}`,
      environment: (typeof process !== 'undefined' ? process.env.NODE_ENV : undefined) || 'production',
      sendDefaultPii: false,
      beforeSend: (event) => scrubSentryEvent(event),
      beforeBreadcrumb: (breadcrumb) => scrubSentryBreadcrumb(breadcrumb),
    });

    const scope = new Scope();
    scope.setClient(client);
    scope.setTag('edition', getExtensionEdition());
    scope.setTag('browser_family', detectBrowserFamily());
    scope.setTag('context', context);
    client.init();

    activeClient = client;
    baseScope = scope;

    const target =
      context === 'background'
        ? typeof self !== 'undefined'
          ? self
          : undefined
        : typeof window !== 'undefined'
          ? window
          : undefined;

    if (target && typeof target.addEventListener === 'function') {
      target.addEventListener('error', (event: Event) => {
        const errorEvent = event as globalThis.ErrorEvent;
        reportError(errorEvent.error ?? errorEvent.message ?? event, {
          where: `${context}.unhandled_error`,
        });
      });
      target.addEventListener('unhandledrejection', (event: Event) => {
        const rejectionEvent = event as PromiseRejectionEvent;
        reportError(rejectionEvent.reason ?? event, {
          where: `${context}.unhandled_rejection`,
        });
      });
    }
  } catch {
    activeClient = null;
    baseScope = null;
  }
}

export function reportError(error: unknown, ctx: ErrorReportContext): void {
  if (!activeClient || !baseScope) return;
  try {
    const scope = baseScope.clone();
    scope.setTag('where', ctx.where);
    if (ctx.platform) {
      scope.setTag('platform', ctx.platform);
    }
    if (ctx.extra) {
      for (const [key, value] of Object.entries(ctx.extra)) {
        scope.setExtra(key, value);
      }
    }
    const normalized = error instanceof Error ? error : new Error(typeof error === 'string' ? error : String(error));
    activeClient.captureException(normalized, undefined, scope);
  } catch {
    /* Error reporting must never throw. */
  }
}
