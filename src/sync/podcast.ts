import type { PlatformInfo } from "./common";
import { PodcastLiZhi } from "./podcast/lizhi";
import { PodcastNetease } from "./podcast/netease";
import { PodcastQingting } from "./podcast/qingting";
import { PodcastQQMusic } from "./podcast/qqmusic";
import { PodcastSpotify } from "./podcast/spotify";
import { PodcastXiaoyuzhou } from "./podcast/xiaoyuzhou";
import { PodcastXimalaya } from "./podcast/ximalaya";

export const PodcastInfoMap: Record<string, PlatformInfo> = {
  PODCAST_QQMUSIC: {
    type: "PODCAST",
    name: "PODCAST_QQMUSIC",
    homeUrl: "https://mp.tencentmusic.com/index",
    faviconUrl: "https://mp.tencentmusic.com/favicon.ico",
    platformName: chrome.i18n.getMessage("platformQQMusic"),
    injectUrl: "https://mp.tencentmusic.com/index",
    injectFunction: PodcastQQMusic,
    tags: ["CN"],
    accountKey: "qqmusic",
  },
  PODCAST_LIZHI: {
    type: "PODCAST",
    name: "PODCAST_LIZHI",
    homeUrl: "https://nj.lizhi.fm/static/newsite/#/index",
    faviconUrl: "https://nj.lizhi.fm/static/newsite/logo240.png",
    platformName: chrome.i18n.getMessage("platformLizhi"),
    injectUrl: "https://nj.lizhi.fm/static/newsite/#/index",
    injectFunction: PodcastLiZhi,
    tags: ["CN"],
    accountKey: "lizhi",
  },
  PODCAST_XIMALAYA: {
    type: "PODCAST",
    name: "PODCAST_XIMALAYA",
    homeUrl: "https://studio.ximalaya.com/opus",
    faviconUrl: "https://www.ximalaya.com/favicon.ico",
    platformName: chrome.i18n.getMessage("platformXimalaya"),
    injectUrl: "https://www.ximalaya.com/reform-upload/page/webCenter/upload",
    injectFunction: PodcastXimalaya,
    tags: ["CN"],
    accountKey: "ximalaya",
  },
  PODCAST_XIAOYUZHOU: {
    type: "PODCAST",
    name: "PODCAST_XIAOYUZHOU",
    homeUrl: "https://podcaster.xiaoyuzhoufm.com/",
    faviconUrl: "https://www.xiaoyuzhoufm.com/favicon.ico",
    platformName: chrome.i18n.getMessage("platformXiaoyuzhou"),
    injectUrl: "https://podcaster.xiaoyuzhoufm.com/dashboard/episodes/new",
    injectFunction: PodcastXiaoyuzhou,
    tags: ["CN"],
    accountKey: "xiaoyuzhou",
  },
  PODCAST_QINGTING: {
    type: "PODCAST",
    name: "PODCAST_QINGTING",
    homeUrl: "https://admin.qingting.fm/content/channels",
    faviconUrl: "https://www.qingting.fm/favicon.ico",
    platformName: chrome.i18n.getMessage("platformQingting"),
    injectUrl: "https://admin.qingting.fm/content/upload_program",
    injectFunction: PodcastQingting,
    tags: ["CN"],
    accountKey: "qingting",
  },
  PODCAST_NETEASE: {
    type: "PODCAST",
    name: "PODCAST_NETEASE",
    homeUrl: "https://music.163.com/st/ncreator/",
    faviconUrl: "https://s4.music.126.net/style/favicon.ico",
    platformName: chrome.i18n.getMessage("platformNeteasePodcast"),
    injectUrl: "https://music.163.com/st/ncreator/upload",
    injectFunction: PodcastNetease,
    tags: ["CN"],
    accountKey: "neteasepodcast",
  },
  PODCAST_SPOTIFY: {
    type: "PODCAST",
    name: "PODCAST_SPOTIFY",
    homeUrl: "https://creators.spotify.com/",
    faviconUrl: "https://cdnv2.ruguoapp.com/FoKl7osSH8MdbCtJ799pJwpUx3amv3.png",
    platformName: chrome.i18n.getMessage("platformSpotify"),
    injectUrl: "https://creators.spotify.com/pod/show",
    injectFunction: PodcastSpotify,
    tags: ["International"],
    accountKey: "spotify",
  },
};
