import { useState } from "react";

export type AuthState = {
  configured: boolean;
  mock?: boolean;
  loggedIn: boolean;
  canBuildPersonal?: boolean;
  user: { uid?: string; name: string; avatar?: string; headline?: string } | null;
  sessions?: number;
};

type Props = {
  auth: AuthState | null;
  onChange: (next: AuthState) => void;
};

export default function AuthButton({ auth, onChange }: Props) {
  const [busy, setBusy] = useState(false);

  // 凭证未配置时（12.05 前）不显示入口，避免出现点了没反应的按钮
  if (!auth || (!auth.configured && !auth.mock)) return null;

  const logout = async () => {
    setBusy(true);
    try {
      await fetch("/api/auth/logout", { method: "POST", credentials: "same-origin" });
      const response = await fetch("/api/auth/status", { credentials: "same-origin", cache: "no-store" });
      onChange(await response.json());
    } finally {
      setBusy(false);
    }
  };

  if (auth.loggedIn && auth.user) {
    return (
      <div className="auth-chip" title={auth.user.headline || "已用知乎账号登录"}>
        {auth.user.avatar ? (
          <img src={auth.user.avatar} alt="" />
        ) : (
          <span className="auth-avatar-fallback">{(auth.user.name || "知")[0]}</span>
        )}
        <span className="auth-name">{auth.user.name}</span>
        {auth.mock && <em className="auth-mock">联调</em>}
        <button type="button" onClick={logout} disabled={busy}>
          退出
        </button>
      </div>
    );
  }

  return (
    <a className="auth-login" href="/api/auth/zhihu/start">
      知乎登录
    </a>
  );
}
