/** Public work links only. Tracking/auth query values are never returned. */
export function canonicalPublishPermalink(
  value: unknown,
  expectedId?: string,
): { platformPostId: string; postUrl: string } | undefined {
  if (typeof value !== 'string' || value.length > 2048) return;
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || (url.port && url.port !== '443')) return;
    const host = url.hostname;
    if ((host === 'www.facebook.com' || host === 'facebook.com') && url.pathname === '/permalink.php') {
      const owner = url.searchParams.get('id'),
        post = url.searchParams.get('story_fbid');
      if (!owner || !post || !/^\w{1,100}$/u.test(owner) || !/^\w{1,200}$/u.test(post)) return;
      url.pathname = `/${owner}/posts/${post}`;
    }
    if (host === 'www.instagram.com' || host === 'instagram.com') {
      const prefixed = /^\/[^/]+\/(p|reel)\/([A-Za-z0-9_-]+)\/?$/u.exec(url.pathname);
      if (prefixed) url.pathname = `/${prefixed[1]}/${prefixed[2]}/`;
    }
    url.search = '';
    url.hash = '';
    const path = url.pathname;
    const valid =
      (host === 't.bilibili.com' && /^\/\d{10,30}\/?$/u.test(path)) ||
      (host === 'www.bilibili.com' && /^\/(?:opus\/(?:cv\d+|\d+)|video\/BV[A-Za-z0-9]+)\/?$/u.test(path)) ||
      ((host === 'douyin.com' || host === 'www.douyin.com') && /^\/(?:video|note)\/\d+\/?$/u.test(path)) ||
      (host === 'www.xiaohongshu.com' && /^\/(?:explore|discovery\/item)\/[a-f0-9]{16,}\/?$/iu.test(path)) ||
      (host === 'www.kuaishou.com' && /^\/short-video\/[A-Za-z0-9_-]+\/?$/u.test(path)) ||
      (['x.com', 'www.x.com', 'twitter.com', 'www.twitter.com'].includes(host) &&
        /^\/(?:i|[^/]+)\/status\/\d+\/?$/u.test(path)) ||
      ((host === 'www.instagram.com' || host === 'instagram.com') && /^\/(?:p|reel)\/[A-Za-z0-9_-]+\/?$/u.test(path)) ||
      ((host === 'www.facebook.com' || host === 'facebook.com') &&
        /^\/(?:[^/]+\/posts\/[^/]+|reel\/\d+)\/?$/u.test(path)) ||
      (host === 'www.zhihu.com' && /^\/(?:pin\/\d+|question\/\d+\/answer\/\d+)\/?$/u.test(path)) ||
      (host === 'zhuanlan.zhihu.com' && /^\/p\/\d+\/?$/u.test(path));
    const id = path.split('/').filter(Boolean).at(-1);
    if (!valid || !id || !/^[\w.-]{1,200}$/u.test(id) || url.href.length > 2048) return;
    if (expectedId !== undefined && id !== expectedId.trim()) return;
    return { platformPostId: id, postUrl: url.href };
  } catch {
    return;
  }
}
