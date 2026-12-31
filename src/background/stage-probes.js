/**
 * Self-contained page probe. Copied into the extension service worker and embedded
 * in desktop injector runs. It must not close over imports: Chrome serializes it,
 * and the desktop bundle inserts its source into the page script.
 */
export function installPublishProcessProbes(config) {
  const root = globalThis;
  if (root.__mpProbesInstalled && typeof root.__mpRestoreProbes === 'function') root.__mpRestoreProbes();
  let spanSequence = 0;
  const runId = Math.random().toString(36).slice(2, 10);
  const emit = (payload) => {
    try {
      if (!Array.isArray(root.__mpProcessTrace)) root.__mpProcessTrace = [];
      if (root.__mpProcessTrace.length < 1024) root.__mpProcessTrace.push(payload);
      if (config && config.mode === 'extension' && typeof chrome !== 'undefined' && chrome.runtime?.sendMessage) {
        const pending = chrome.runtime.sendMessage({
          type: 'MULTIPOST_PUBLISH_PROCESS',
          traceId: config.traceId,
          platform: config.platform,
          ...payload,
        });
        if (pending && typeof pending.catch === 'function') void pending.catch(() => undefined);
      }
    } catch {
      /* Telemetry must not break the publisher. */
    }
  };
  root.__mpProcessTrace = [];
  root.__mpPublishProcess = emit;
  root.__mpSpan = async (step, run, outcome) => {
    const depth = Number(root.__mpSpanDepth) || 0;
    root.__mpSpanDepth = depth + 1;
    const spanId = `${step}.${runId}.${++spanSequence}`;
    const startedAt = Date.now();
    emit({ kind: 'span_start', step, spanId, startedAt, outcome: 'started' });
    try {
      const value = await run();
      const endedAt = Date.now();
      emit({
        kind: 'span_end',
        step,
        spanId,
        startedAt,
        endedAt,
        durationMs: Math.max(0, endedAt - startedAt),
        outcome: outcome || 'unknown',
      });
      return value;
    } catch (error) {
      const endedAt = Date.now();
      emit({
        kind: 'span_end',
        step,
        spanId,
        startedAt,
        endedAt,
        durationMs: Math.max(0, endedAt - startedAt),
        outcome: 'failed',
      });
      throw error;
    } finally {
      root.__mpSpanDepth = Math.max(0, (Number(root.__mpSpanDepth) || 1) - 1);
    }
  };
  // Instant outcome marker for injector checkpoints (e.g. title not written, cover editor stuck).
  root.__mpMark = (step, outcome, reasonCode) => {
    const spanId = `${step}.mark.${runId}.${++spanSequence}`;
    const at = Date.now();
    // A lone span_end: no open span exists that injector completion could force-close as unknown.
    emit({ kind: 'span_end', step, spanId, startedAt: at, endedAt: at, durationMs: 0, outcome: outcome || 'unknown', reasonCode });
  };
  if (root.__mpProbesInstalled) return;
  root.__mpProbesInstalled = true;

  const originals = {};
  const isSubmitLabel = (text) => {
    if (!text || text.length > 16) return false;
    if (/(继续|下一步|上传|选择|定时|Next)/u.test(text)) return false;
    return /^(?:publish|post|share|submit|send|tweet|发布|发表|投稿|立即投稿|发送|立即发布|发布笔记|发布视频|发布动态|发帖|分享)$/iu.test(
      text,
    );
  };
  const elementText = (node) => {
    const text = node && typeof node.textContent === 'string' ? node.textContent : '';
    return text.replace(/\s+/g, ' ').trim().slice(0, 40);
  };
  const coverHint = (element) => {
    try {
      const parent =
        typeof element.closest === 'function'
          ? element.closest("[class*='cover' i], [class*='banner' i], [class*='thumb' i]")
          : null;
      return `${element.id || ''} ${element.name || ''} ${element.className || ''} ${element.getAttribute?.('aria-label') || ''} ${parent ? 'cover' : ''}`;
    } catch {
      return '';
    }
  };
  const around = (step, outcome, fn) => {
    if (root.__mpSpanDepth) return fn();
    const spanId = `${step}.${runId}.${++spanSequence}`;
    const startedAt = Date.now();
    emit({ kind: 'span_start', step, spanId, startedAt, outcome: 'started' });
    try {
      const value = fn();
      const endedAt = Date.now();
      emit({
        kind: 'span_end',
        step,
        spanId,
        startedAt,
        endedAt,
        durationMs: Math.max(0, endedAt - startedAt),
        outcome,
      });
      return value;
    } catch (error) {
      const endedAt = Date.now();
      emit({
        kind: 'span_end',
        step,
        spanId,
        startedAt,
        endedAt,
        durationMs: Math.max(0, endedAt - startedAt),
        outcome: 'failed',
      });
      throw error;
    }
  };

  if (typeof HTMLElement === 'function' && typeof HTMLElement.prototype.click === 'function') {
    originals.click = HTMLElement.prototype.click;
    HTMLElement.prototype.click = function click() {
      if (!this.isContentEditable && isSubmitLabel(elementText(this)))
        return around('submit', 'unknown', () => originals.click.call(this));
      return originals.click.call(this);
    };
  }
  if (typeof EventTarget === 'function' && EventTarget.prototype?.dispatchEvent) {
    originals.dispatchEvent = EventTarget.prototype.dispatchEvent;
    EventTarget.prototype.dispatchEvent = function dispatchEvent(event) {
      const type = event?.type;
      if (type === 'paste') return around('text_fill', 'succeeded', () => originals.dispatchEvent.call(this, event));
      if (type === 'click' && isSubmitLabel(elementText(this))) {
        return around('submit', 'unknown', () => originals.dispatchEvent.call(this, event));
      }
      return originals.dispatchEvent.call(this, event);
    };
  }
  if (typeof HTMLInputElement === 'function') {
    const files = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'files');
    if (files?.set) {
      originals.files = files;
      Object.defineProperty(HTMLInputElement.prototype, 'files', {
        configurable: true,
        enumerable: files.enumerable,
        get: files.get,
        set(value) {
          const step = /cover|封面|banner|thumb|poster/iu.test(coverHint(this)) ? 'cover_staging' : 'media_upload';
          return around(step, 'unknown', () => files.set.call(this, value));
        },
      });
    }
    const value = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
    if (value?.set) {
      originals.value = value;
      Object.defineProperty(HTMLInputElement.prototype, 'value', {
        configurable: true,
        enumerable: value.enumerable,
        get: value.get,
        set(next) {
          const fieldType = String(this.type || '').toLowerCase();
          const schedule = /日期|时间|date|time|yyyy/iu.test(
            `${this.placeholder || ''} ${this.getAttribute?.('format') || ''} ${this.getAttribute?.('aria-label') || ''}`,
          );
          if (
            fieldType === 'file' ||
            fieldType === 'hidden' ||
            fieldType === 'checkbox' ||
            fieldType === 'radio' ||
            schedule
          ) {
            return value.set.call(this, next);
          }
          return around('text_fill', 'succeeded', () => value.set.call(this, next));
        },
      });
    }
  }

  root.__mpRestoreProbes = () => {
    if (originals.click) HTMLElement.prototype.click = originals.click;
    if (originals.dispatchEvent) EventTarget.prototype.dispatchEvent = originals.dispatchEvent;
    if (originals.files) Object.defineProperty(HTMLInputElement.prototype, 'files', originals.files);
    if (originals.value) Object.defineProperty(HTMLInputElement.prototype, 'value', originals.value);
    root.__mpProbesInstalled = false;
    root.__mpSpanDepth = 0;
  };
}

export function restorePublishProcessProbes() {
  const restore = globalThis.__mpRestoreProbes;
  if (typeof restore === 'function') restore();
}

export const PROBE_INSTALLER_SOURCE = installPublishProcessProbes.toString();

/** Execution-boundary span. Script completion stays unknown; a throw is failed. */
export async function recordInjectorBoundary(run) {
  const root = globalThis;
  const startedAt = Date.now();
  const spanId = 'injector_run';
  const emit = (payload) => {
    try {
      if (typeof root.__mpPublishProcess === 'function') root.__mpPublishProcess(payload);
    } catch {
      /* ignore */
    }
  };
  emit({ kind: 'span_start', step: 'injector_run', spanId, startedAt, outcome: 'started' });
  let outcome = 'unknown';
  try {
    return await run();
  } catch (error) {
    outcome = 'failed';
    throw error;
  } finally {
    const endedAt = Date.now();
    emit({
      kind: 'span_end',
      step: 'injector_run',
      spanId,
      startedAt,
      endedAt,
      durationMs: Math.max(0, endedAt - startedAt),
      outcome,
    });
  }
}
