import { useEffect } from "react";

type Props = {
  open: boolean;
  mode?: "topic" | "personal";
  topic: string;
  onLogin: () => void;
  onContinueGuest: () => void;
  onClose: () => void;
};

export default function LoginModal({ open, mode = "topic", topic, onLogin, onContinueGuest, onClose }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  const isPersonal = mode === "personal";

  return (
    <div className="login-overlay" onClick={onClose} role="dialog" aria-modal="true" aria-label="知乎登录">
      <div className="login-panel" onClick={(event) => event.stopPropagation()}>
        <button type="button" className="duel-close login-close" onClick={onClose} aria-label="关闭">
          ✕
        </button>

        <div className="login-mark" aria-hidden="true">
          <svg viewBox="0 0 48 48" fill="none">
            <circle cx="24" cy="24" r="21" stroke="currentColor" strokeWidth="1.4" opacity="0.4" />
            <circle cx="24" cy="24" r="14" stroke="currentColor" strokeWidth="1.8" opacity="0.75" />
            <circle cx="24" cy="24" r="7" stroke="currentColor" strokeWidth="2.2" />
            <circle cx="24" cy="24" r="2.2" fill="currentColor" />
          </svg>
        </div>

        <span className="duel-kicker">ZHIHU OAUTH · 知乎登录</span>
        <h2 className="login-title">{isPersonal ? "登录生成你的专属知乎年轮" : "登录后为你切开十年年轮"}</h2>
        <p className="login-desc">
          {isPersonal ? (
            <>授权后将基于你公开的知乎创作与收藏记录按年份切出专属年轮；仅用于本次分析，不修改你的任何内容。</>
          ) : (
            <>
              即将检索「<strong>{topic}</strong>」的十年真实回答。用知乎账号授权登录后会自动继续生成，无需重新输入。
            </>
          )}
        </p>

        <div className="login-actions">
          <button type="button" className="button button-primary login-cta" onClick={onLogin}>
            前往知乎登录
            <span aria-hidden="true">→</span>
          </button>
          {!isPersonal && (
            <button type="button" className="login-guest" onClick={onContinueGuest}>
              暂不登录，直接体验
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
