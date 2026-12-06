import { useEffect, useState } from "react";

type Props = {
  open: boolean;
  topic: string;
  personal?: boolean;
  year: number | null;
  onClose: () => void;
};

export default function ShareCard({ open, topic, personal = false, year, onClose }: Props) {
  const [copied, setCopied] = useState(false);
  const [ideaCopied, setIdeaCopied] = useState(false);
  const [pngBusy, setPngBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      setCopied(false);
      setIdeaCopied(false);
    }
  }, [open]);

  if (!open) return null;

  const posterUrl = personal
    ? `/api/poster?mode=me${year ? `&year=${year}` : ""}`
    : `/api/poster?topic=${encodeURIComponent(topic)}${year ? `&year=${year}` : ""}`;
  const shareUrl = personal
    ? window.location.origin
    : `${window.location.origin}/?topic=${encodeURIComponent(topic)}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };

  // 为「活动广场人气」准备的一段可直接发到知乎想法的文案
  const copyIdea = async () => {
    const text = [
      "【知乎年轮】一个问题，十年答案。",
      "",
      "输入一个话题，它会把知乎十年的真实回答按年份切开，画成一圈圈观点年轮：",
      "径向是时间，弧长是那年并存的几个阵营，每个阵营下面都挂着真实回答。",
      "",
      `我试了「${topic}」，能看见共识一年一年怎么迁移，还能让最早一年和今年当场对质。`,
      "",
      `👉 ${shareUrl}`,
      "（知乎黑客松 S3 参赛作品，点开玩玩，顺手点个赞 😄）"
    ].join("\n");
    try {
      await navigator.clipboard.writeText(text);
      setIdeaCopied(true);
      setTimeout(() => setIdeaCopied(false), 2200);
    } catch {
      setIdeaCopied(false);
    }
  };

  const downloadPng = async () => {
    setPngBusy(true);
    try {
      const response = await fetch(posterUrl);
      const svgText = await response.text();
      const svgBlob = new Blob([svgText], { type: "image/svg+xml;charset=utf-8" });
      const blobUrl = URL.createObjectURL(svgBlob);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const el = new Image();
          el.onload = () => resolve(el);
          el.onerror = () => reject(new Error("海报图像加载失败"));
          el.src = blobUrl;
        });
        const canvas = document.createElement("canvas");
        canvas.width = 1080;
        canvas.height = 1440;
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("Canvas 不可用");
        ctx.drawImage(img, 0, 0, 1080, 1440);
        const pngUrl = canvas.toDataURL("image/png");
        const link = document.createElement("a");
        link.href = pngUrl;
        link.download = `知乎年轮-${topic}.png`;
        link.click();
      } finally {
        URL.revokeObjectURL(blobUrl);
      }
    } catch {
      /* 若浏览器限制 Canvas 导出，用户仍可点下方 SVG 下载 */
    } finally {
      setPngBusy(false);
    }
  };

  return (
    <div className="share-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label="分享卡">
      <div className="share-panel" onClick={(event) => event.stopPropagation()}>
        <header className="share-head">
          <div>
            <span className="duel-kicker">SHARE CARD · 分享卡</span>
            <h2>把这一圈年轮发给朋友</h2>
          </div>
          <button type="button" className="duel-close" onClick={onClose} aria-label="关闭">
            ✕
          </button>
        </header>

        <div className="share-body">
          <img className="share-poster" src={posterUrl} alt={`${topic} 的观点年轮分享卡`} />
          <div className="share-side">
            <p className="share-hint">
              分享卡会带上话题、{year ?? "最新"} 年的主流答案、共识度、阵营占比，以及底部的决策卡（这条论据今天还能不能用）。下载后可以直接发到朋友圈、小红书或知乎想法。
            </p>
            <button type="button" className="button button-primary" onClick={downloadPng} disabled={pngBusy}>
              {pngBusy ? "正在生成 PNG…" : "下载分享卡（PNG）"}
            </button>
            <a className="button button-ghost" href={posterUrl} download={`知乎年轮-${topic}.svg`}>
              下载矢量图（SVG）
            </a>
            <button type="button" className="button button-ghost" onClick={copy}>
              {copied ? "链接已复制 ✓" : "复制年轮链接"}
            </button>
            <button type="button" className="button button-ghost" onClick={copyIdea}>
              {ideaCopied ? "文案已复制 ✓" : "复制想法文案（含推荐语）"}
            </button>
            <code className="share-url">{shareUrl}</code>
            <p className="share-note">PNG 可直接发微信朋友圈、小红书与知乎想法；SVG 适合高清排版或缩放。</p>
          </div>
        </div>
      </div>
    </div>
  );
}
