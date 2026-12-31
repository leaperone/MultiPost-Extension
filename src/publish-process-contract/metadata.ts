import type { PublishProcessContentMetadata } from './types';

interface LooseDraftShape {
  title?: string;
  content?: string;
  text?: string;
  markdownContent?: string;
  htmlContent?: string;
  description?: string;
  digest?: string;
  images?: unknown[];
  videos?: unknown[];
  video?: unknown;
  audio?: unknown;
  cover?: unknown;
  verticalCover?: unknown;
  horizontalCover?: unknown;
}

function countArray(value: unknown): number {
  return Array.isArray(value) ? value.length : 0;
}

function hasObject(value: unknown): boolean {
  return value !== null && value !== undefined && typeof value === 'object';
}

/** Derive allowlisted metadata from draft-like objects; never copy raw text or URLs. */
export function buildContentMetadata(draft: LooseDraftShape): PublishProcessContentMetadata {
  const title = typeof draft.title === 'string' ? draft.title : '';
  const content =
    [draft.markdownContent, draft.content, draft.text, draft.description, draft.htmlContent, draft.digest].find(
      (value): value is string => typeof value === 'string',
    ) ?? '';
  const imageCount = countArray(draft.images);
  const videoCount = countArray(draft.videos) + (hasObject(draft.video) ? 1 : 0);
  const audioCount = hasObject(draft.audio) ? 1 : 0;
  const mediaCount = imageCount + videoCount + audioCount;
  let mediaKind: PublishProcessContentMetadata['mediaKind'] = 'none';
  if (mediaCount > 0) {
    const kinds = new Set<string>();
    if (imageCount > 0) kinds.add('image');
    if (videoCount > 0) kinds.add('video');
    if (audioCount > 0) kinds.add('audio');
    mediaKind = kinds.size > 1 ? 'mixed' : (kinds.values().next().value as 'image' | 'video' | 'audio');
  }
  const hasCover = hasObject(draft.cover);
  const hasHorizontal = hasObject(draft.horizontalCover);
  const hasVertical = hasObject(draft.verticalCover);
  return {
    textLength: content.length,
    hasTitle: title.trim().length > 0,
    mediaKind,
    mediaCount,
    imageCount,
    videoCount,
    coverFlags: {
      hasCover,
      hasHorizontalCover: hasHorizontal,
      hasVerticalCover: hasVertical,
    },
  };
}

export function mergeVideoDimensions(
  metadata: PublishProcessContentMetadata,
  dims: { width?: number; height?: number; durationSec?: number },
): PublishProcessContentMetadata {
  const width = dims.width;
  const height = dims.height;
  let aspectRatioLabel: PublishProcessContentMetadata['aspectRatioLabel'] = 'unknown';
  if (width && height) {
    if (width === height) aspectRatioLabel = 'square';
    else aspectRatioLabel = width > height ? 'landscape' : 'portrait';
  }
  return {
    ...metadata,
    videoWidth: width,
    videoHeight: height,
    videoDurationSec: dims.durationSec,
    aspectRatioLabel,
  };
}
