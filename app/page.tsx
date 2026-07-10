"use client";

import { ChangeEvent, useEffect, useMemo, useRef, useState } from "react";

type LocalMedia = { url: string; name: string; type: "image" | "video"; liveUrl?: string; liveName?: string };
type Post = { id: string; date: string; time: string; text: string; media: LocalMedia[] };
type ThemeName = "paper" | "mist" | "night" | "minimal";

const themes: { id: ThemeName; label: string }[] = [
  { id: "paper", label: "暖纸" },
  { id: "mist", label: "雾蓝" },
  { id: "night", label: "夜墨" },
  { id: "minimal", label: "清简" },
];

const imageExt = /\.(jpe?g|png|gif|webp|avif)$/i;
const videoExt = /\.(mp4|mov|webm|m4v)$/i;

function highlightText(text: string) {
  return text.split(/(#[^#\n]+#|@[\w\u3400-\u9fff-]+)/g).filter(Boolean).map((part, index) => {
    if (part.startsWith("#") && part.endsWith("#")) return <span className="topic" key={index}>{part}</span>;
    if (part.startsWith("@")) return <span className="mention" key={index}>{part}</span>;
    return part;
  });
}

function RichText({ text }: { text: string }) {
  const lines = text.split("\n");
  const output: React.ReactNode[] = [];
  let forwarded: string[] = [];
  const flushForwarded = () => {
    if (!forwarded.length) return;
    output.push(<div className="repost-block" key={`repost-${output.length}`}>{forwarded.map((line, index) => <span key={index}>{highlightText(line)}{index < forwarded.length - 1 && <br />}</span>)}</div>);
    forwarded = [];
  };
  lines.forEach((line) => {
    const match = line.match(/^\s*>\s?(.*)$/);
    if (match) { if (match[1].trim()) forwarded.push(match[1]); return; }
    flushForwarded();
    if (line.trim()) output.push(<span className="text-line" key={`line-${output.length}`}>{highlightText(line)}<br /></span>);
  });
  flushForwarded();
  return <>{output}</>;
}

function parseArchive(files: File[]) {
  const lookup = new Map<string, File>();
  files.forEach((file) => {
    const path = file.webkitRelativePath || file.name;
    lookup.set(path, file);
    lookup.set(path.split("/").slice(1).join("/"), file);
  });

  const mediaUrls: string[] = [];
  const posts: Post[] = [];
  const markdownFiles = files.filter((file) => /\d{4}-\d{2}-\d{2}\.md$/i.test(file.name));

  return Promise.all(markdownFiles.map(async (file) => {
    const path = file.webkitRelativePath || file.name;
    const date = file.name.replace(/\.md$/i, "");
    const content = await file.text();
    const blocks = content.split(/\n---\s*(?:\n|$)/);

    blocks.forEach((block) => {
      const timeMatch = block.match(/^###\s+(\d{2}:\d{2}:\d{2})/m);
      if (!timeMatch) return;
      const id = block.match(/<!--\s*weibo_id:\s*([^\s]+)\s*-->/)?.[1] || `${date}-${timeMatch[1]}`;
      const refs = [...block.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)].map((match) => decodeURIComponent(match[1]));
      let text = block
        .replace(/^###.*$/m, "")
        .replace(/^##\s+\d{4}-\d{2}-\d{2}\s+\[[^\]]+\]\s+微博存档\s*$/gm, "")
        .replace(/<!--.*?-->/gs, "")
        .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
        .replace(/\[Live Photo[^\]]*\]\([^)]+\)/gi, "")
        .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
        .replace(/^#{1,6}\s+/gm, "")
        .trim();
      const monthPath = path.split("/").slice(0, -1).join("/");
      const media: LocalMedia[] = [];
      const postVideos = files.filter((candidate) => videoExt.test(candidate.name) && candidate.name.includes(id));
      const usedVideos = new Set<File>();

      if (postVideos.length) {
        text = text.split("\n").filter((line) => {
          const plain = line.replace(/^\s*>\s?/, "").trim();
          return plain !== "网页链接" && plain !== "视频" && plain !== "转发视频";
        }).map((line) => line.replace(/[\w\u3400-\u9fff]+的(?:微博|优酷)视频\s*$/, "").trimEnd()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
      }

      const mediaIndex = (filename: string) => filename.match(/_(\d+)\.[^.]+$/)?.[1] || "1";

      refs.forEach((ref) => {
        const clean = ref.replace(/^\.\//, "");
        const candidate = lookup.get(`${monthPath}/${clean}`) || lookup.get(`${date.slice(0, 7)}/${clean}`);
        if (candidate) {
          const url = URL.createObjectURL(candidate); mediaUrls.push(url);
          const index = mediaIndex(candidate.name);
          const liveFile = imageExt.test(candidate.name) ? postVideos.find((video) => mediaIndex(video.name) === index) : undefined;
          let liveUrl: string | undefined;
          if (liveFile) {
            liveUrl = URL.createObjectURL(liveFile); mediaUrls.push(liveUrl); usedVideos.add(liveFile);
          }
          media.push({ url, name: candidate.name, type: videoExt.test(candidate.name) ? "video" : "image", liveUrl, liveName: liveFile?.name });
        }
      });

      postVideos.filter((candidate) => !usedVideos.has(candidate)).forEach((candidate) => {
        const url = URL.createObjectURL(candidate); mediaUrls.push(url);
        media.push({ url, name: candidate.name, type: "video" });
      });

      posts.push({ id, date, time: timeMatch[1], text, media });
    });
  })).then(() => ({ posts: posts.sort((a, b) => `${b.date} ${b.time}`.localeCompare(`${a.date} ${a.time}`)), mediaUrls }));
}

export default function Home() {
  const [posts, setPosts] = useState<Post[]>([]);
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [month, setMonth] = useState("全部");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [showArchiveTitle, setShowArchiveTitle] = useState(false);
  const [fontMode, setFontMode] = useState<"sans" | "serif">("sans");
  const [theme, setTheme] = useState<ThemeName>("paper");
  const [lightbox, setLightbox] = useState<{ items: LocalMedia[]; index: number } | null>(null);
  const urlsRef = useRef<string[]>([]);

  useEffect(() => () => urlsRef.current.forEach(URL.revokeObjectURL), []);
  useEffect(() => {
    const saved = window.localStorage.getItem("weibo-archive-theme") as ThemeName | null;
    if (saved && themes.some((item) => item.id === saved)) setTheme(saved);
  }, []);

  function chooseTheme(nextTheme: ThemeName) {
    setTheme(nextTheme);
    window.localStorage.setItem("weibo-archive-theme", nextTheme);
  }

  async function selectFolder(event: ChangeEvent<HTMLInputElement>) {
    const files = Array.from(event.target.files || []);
    if (!files.length) return;
    setLoading(true); setError("");
    urlsRef.current.forEach(URL.revokeObjectURL);
    try {
      const parsed = await parseArchive(files);
      urlsRef.current = parsed.mediaUrls;
      setPosts(parsed.posts);
      const root = (files[0].webkitRelativePath || "微博存档").split("/")[0];
      setName(root); setMonth("全部"); setQuery("");
      if (!parsed.posts.length) setError("没有找到可解析的微博 Markdown 文件，请选择用户名文件夹本身。");
    } catch {
      setError("读取文件夹时遇到问题，请确认浏览器已获得文件访问权限。");
    } finally { setLoading(false); event.target.value = ""; }
  }

  const months = useMemo(() => ["全部", ...Array.from(new Set(posts.map((post) => post.date.slice(0, 7))))], [posts]);
  const filtered = useMemo(() => posts.filter((post) => (month === "全部" || post.date.startsWith(month)) && (!query || post.text.toLowerCase().includes(query.toLowerCase()))), [posts, month, query]);
  const imageCount = useMemo(() => posts.reduce((sum, post) => sum + post.media.filter((m) => m.type === "image").length, 0), [posts]);
  const videoCount = useMemo(() => posts.reduce((sum, post) => sum + post.media.filter((m) => m.type === "video" || m.liveUrl).length, 0), [posts]);

  return (
    <main className={`app-shell theme-${theme} font-${fontMode}`}>
      <header className="topbar">
        <a className="brand" href="#top" aria-label="浮光微博档案首页"><span className="brand-mark">浮</span><span>浮光微博档案</span></a>
        {posts.length > 0 && <label className="search"><span>⌕</span><input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="搜索这位用户的微博" aria-label="搜索微博" /></label>}
        <label className="folder-button compact"><input type="file" multiple onChange={selectFolder} {...({ webkitdirectory: "" } as object)} />更换文件夹</label>
      </header>

      {posts.length === 0 ? (
        <section className="welcome" id="top">
          <div className="welcome-copy">
            <div className="eyebrow"><span /> 只在你的浏览器中读取</div>
            <h1>让散落在硬盘里的<br /><em>微博重新发光。</em></h1>
            <p>选择一个以微博用户名命名的存档文件夹。文字、照片、Live Photo 与视频会被整理成一条安静、顺滑的个人时间线。</p>
            <label className="folder-button hero-button"><input type="file" multiple onChange={selectFolder} {...({ webkitdirectory: "" } as object)} />{loading ? "正在整理存档…" : "选择微博用户文件夹"}<span>→</span></label>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="privacy-note"><span>◉</span><div><strong>你的存档不会离开设备</strong><br />页面直接读取本地文件，不上传、不保存。</div></div>
          </div>
          <div className="welcome-art" aria-hidden="true"><div className="sun" /><div className="photo photo-a" /><div className="photo photo-b" /><div className="archive-card"><span>2019 — 2026</span><strong>私人影像志</strong><i>每一帧，都值得被看见</i></div></div>
        </section>
      ) : (
        <div className="archive" id="top">
          <section className="profile">
            <div className="avatar">{name.slice(0, 1)}</div>
            <div className="profile-main"><div className="eyebrow"><span /> 本地微博存档</div><h1>{name}</h1><p>一份由时间与影像编织的个人微博记录</p></div>
            <div className="stats"><div><strong>{posts.length}</strong><span>条微博</span></div><div><strong>{imageCount}</strong><span>张图片</span></div><div><strong>{videoCount}</strong><span>段视频</span></div></div>
          </section>

          <section className="display-settings" aria-label="显示设置">
            <strong>显示设置</strong>
            <label className="switch-option"><input type="checkbox" checked={showArchiveTitle} onChange={(e) => setShowArchiveTitle(e.target.checked)} /><span className="switch" />显示“日期 [用户名] 微博存档”</label>
            <div className="theme-option"><span>主题</span><div className="theme-picker">{themes.map((item) => <button type="button" key={item.id} className={theme === item.id ? "active" : ""} onClick={() => chooseTheme(item.id)} aria-pressed={theme === item.id}><i className={`theme-dot ${item.id}`} />{item.label}</button>)}</div></div>
            <label className="font-option"><span>微博正文字体</span><select value={fontMode} onChange={(e) => setFontMode(e.target.value as "sans" | "serif")}><option value="sans">无衬线体（默认）</option><option value="serif">衬线体</option></select></label>
          </section>

          <div className="archive-layout">
            <aside className="sidebar"><div className="sidebar-label">时间索引</div><nav>{months.map((item) => <button className={month === item ? "active" : ""} onClick={() => setMonth(item)} key={item}><span>{item === "全部" ? "全部微博" : item.replace("-", " · ")}</span>{item !== "全部" && <small>{posts.filter((p) => p.date.startsWith(item)).length}</small>}</button>)}</nav></aside>
            <section className="feed">
              <div className="feed-heading"><div><span>{month === "全部" ? "全部时光" : month}</span><h2>{filtered.length ? `${filtered.length} 个瞬间` : "没有找到相关微博"}</h2></div><span className="sort">由新到旧 ↓</span></div>
              {filtered.map((post) => <article className="post" key={`${post.id}-${post.time}`}>
                <div className="date-rail"><strong>{post.date.slice(8)}</strong><span>{post.date.slice(0, 7).replace("-", ".")}</span></div>
                <div className="post-body"><div className="post-meta"><span>{post.time}</span><i>微博 #{post.id.slice(-6)}</i></div>{showArchiveTitle && <div className="archive-title">{post.date} [{name}] 微博存档</div>}<div className="post-text">{post.text ? <RichText text={post.text} /> : "分享图片"}</div>
                  {post.media.length > 0 && <div className={`media-grid count-${Math.min(post.media.length, 6)}`}>
                    {post.media.some((media) => media.type === "video") && <div className="video-intro"><span>▶</span> 视频</div>}
                    {post.media.slice(0, 9).map((media, index) => media.type === "video" ? <video key={media.url} src={media.url} controls preload="metadata" /> : <button className="media-button" key={media.url} onClick={() => setLightbox({ items: post.media.filter((m) => m.type === "image"), index: post.media.filter((m) => m.type === "image").findIndex((m) => m.url === media.url) })}><img src={media.url} alt={`${name} 于 ${post.date} 发布的图片 ${index + 1}`} loading="lazy" />{media.liveUrl && <span className="live-badge" title="Live Photo"><b>◉</b> LIVE</span>}{index === 8 && post.media.length > 9 && <span className="more">+{post.media.length - 9}</span>}</button>)}
                  </div>}
                </div>
              </article>)}
            </section>
          </div>
        </div>
      )}

      {lightbox && <div className="lightbox" role="dialog" aria-modal="true" aria-label="图片查看器" onClick={() => setLightbox(null)}><button className="close" onClick={() => setLightbox(null)} aria-label="关闭">×</button>{lightbox.items.length > 1 && <button className="prev" aria-label="上一张" onClick={(e) => { e.stopPropagation(); setLightbox({ ...lightbox, index: (lightbox.index - 1 + lightbox.items.length) % lightbox.items.length }); }}>←</button>}{lightbox.items[lightbox.index]?.liveUrl ? <video className="lightbox-live" key={lightbox.items[lightbox.index].liveUrl} src={lightbox.items[lightbox.index].liveUrl} poster={lightbox.items[lightbox.index].url} autoPlay muted loop playsInline controls onClick={(e) => e.stopPropagation()} /> : <img src={lightbox.items[lightbox.index]?.url} alt="微博大图" onClick={(e) => e.stopPropagation()} />}{lightbox.items.length > 1 && <button className="next" aria-label="下一张" onClick={(e) => { e.stopPropagation(); setLightbox({ ...lightbox, index: (lightbox.index + 1) % lightbox.items.length }); }}>→</button>}<div className="counter">{lightbox.items[lightbox.index]?.liveUrl ? "LIVE · " : ""}{lightbox.index + 1} / {lightbox.items.length}</div></div>}
    </main>
  );
}
