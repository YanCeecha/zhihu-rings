import { useEffect, useState } from "react";

type Props = {
  open: boolean;
  topic: string;
  year: number | null;
  onClose: () => void;
};

export default function ShareCard({ open, topic, year, onClose }: Props) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) setCopied(false);
  }, [open]);

  if (!open) return null;

  const posterUrl = `/api/poster?topic=${encodeURIComponent(topic)}${year ? `&year=${year}` : ""}`;
  const shareUrl = `${window.location.origin}/?topic=${encodeURIComponent(topic)}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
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
              分享卡会带上话题、{year ?? "最新"} 年的主流答案、共识度与阵营占比。下载后可以直接发到朋友圈、小红书或知乎想法。
            </p>
            <a className="button button-primary" href={posterUrl} download={`知乎年轮-${topic}.svg`}>
              下载分享卡（SVG）
            </a>
            <button type="button" className="button button-ghost" onClick={copy}>
              {copied ? "链接已复制 ✓" : "复制年轮链接"}
            </button>
            <code className="share-url">{shareUrl}</code>
            <p className="share-note">SVG 可直接拖进微信/iOS 备忘录转成图片，或丢进浏览器另存为 PNG。</p>
          </div>
        </div>
      </div>
    </div>
  );
}
