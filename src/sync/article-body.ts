export interface ArticleBodySource {
  htmlContent?: string;
  markdownContent?: string;
  content?: string;
}

/**
 * Article publishers read `htmlContent`, but tasks created through the API
 * may only carry the documented `content` field. Fall back to it so the
 * body is not lost (and never becomes the literal string "undefined").
 */
export function resolveArticleBody(data: ArticleBodySource): {
  htmlContent: string;
  markdownContent: string;
} {
  return {
    htmlContent: data.htmlContent || data.content || "",
    markdownContent: data.markdownContent || "",
  };
}
