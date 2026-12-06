import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ApiError, CancelledError, fetchHealth, fetchTopics, generatePersonalRings, generateRings } from "./api";
import Landing from "./components/Landing";
import DanmakuLayer from "./components/DanmakuLayer";
import RingChart from "./components/RingChart";
import DetailPanel from "./components/DetailPanel";
import VerdictBar from "./components/VerdictBar";
import AuthButton from "./components/AuthButton";
import LoginModal from "./components/LoginModal";
import ThemeToggle from "./components/ThemeToggle";
import type { AuthState } from "./components/AuthButton";
import type { ProgressEvent, RingResult, TopicGroup } from "./types";

const DuelModal = lazy(() => import("./components/DuelModal"));
const ShareCard = lazy(() => import("./components/ShareCard"));

function describe(event: ProgressEvent): string | null {
  switch (event.type) {
    case "collect_start":
      return "正在检索知乎站内与全网内容…";
    case "collect_done":
      return `已采集 ${event.count ?? 0} 条带时间的内容`;
    case "gap_fill_start":
      return `正在补齐缺失年份：${(event.years as number[] | undefined)?.join("、") ?? ""}`;
    case "gap_fill_done":
      return event.count ? `补采到 ${event.count} 条历史内容` : null;
    case "buckets_ready":
      return `按年份切成 ${(event.years as number[] | undefined)?.length ?? 0} 圈`;
    case "synthesis_start":
      return event.range ? `知乎直答正在提炼 ${event.range}…` : "知乎直答正在提炼每一年的主流答案…";
    case "synthesis_done":
      return event.range
        ? `${event.range} 已提炼出 ${event.years ?? 0} 个年份的观点阵营`
        : `已提炼 ${event.years ?? 0} 个年份的观点阵营`;
    case "synthesis_error":
      return event.range ? `${event.range} 的知乎直答提炼失败，改用规则综合` : "知乎直答暂不可用，改用规则综合（会在页面上标注）";
    case "advice_start":
      return "正在把十圈共识翻译成「今年还怎么用」…";
    case "advice_done":
      return event.generatedBy === "zhida" ? "决策卡已生成（知乎直答）" : "决策卡已生成（规则版）";
    case "done":
      return "年轮生成完成";
    default:
      return null;
  }
}

export default function App() {
  const [view, setView] = useState<"landing" | "rings">("landing");
  const [input, setInput] = useState("");
  const [topic, setTopic] = useState("");
  const [result, setResult] = useState<RingResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [progress, setProgress] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [topics, setTopics] = useState<TopicGroup | null>(null);
  const [health, setHealth] = useState<{ dataSource: string; streaming?: boolean } | null>(null);
  const [healthReady, setHealthReady] = useState(false);
  const deepLinkRanRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [selectedStance, setSelectedStance] = useState<string | null>(null);
  const [duelOpen, setDuelOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [loginPrompt, setLoginPrompt] = useState<{ mode: "topic" | "personal"; topic: string } | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [theme, setTheme] = useState<"dark" | "amber">(() => {
    const preset = new URLSearchParams(window.location.search).get("theme");
    if (preset === "amber" || preset === "dark") return preset;
    try {
      return (window.localStorage.getItem("rings:theme") as "dark" | "amber") || "dark";
    } catch {
      return "dark";
    }
  });

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try {
      window.localStorage.setItem("rings:theme", theme);
    } catch {
      /* 隐私模式忽略 */
    }
  }, [theme]);
  const [auth, setAuth] = useState<AuthState | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const loginReturnRef = useRef<{ status: string | null; reason: string | null }>({ status: null, reason: null });

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const loginStatus = params.get("login");
    const loginReason = params.get("reason");
    loginReturnRef.current = { status: loginStatus, reason: loginReason };

    if (loginStatus) {
      try {
        const cleanUrl = new URL(window.location.href);
        cleanUrl.searchParams.delete("login");
        cleanUrl.searchParams.delete("reason");
        window.history.replaceState(null, "", cleanUrl.toString());
      } catch {
        /* 忽略 */
      }
    }

    fetch("/api/auth/status", { credentials: "same-origin", cache: "no-store" })
      .then((response) => response.json())
      .then((nextAuth: AuthState) => {
        setAuth(nextAuth);
        if (loginStatus === "ok") {
          setNotice(
            nextAuth?.loggedIn
              ? "已用知乎账号登录。"
              : "登录状态未生效，请检查浏览器是否禁用了 Cookie 后再试一次。"
          );
        } else if (loginStatus === "failed") {
          setNotice(
            loginReason
              ? `知乎登录未完成（${loginReason.slice(0, 60)}），可以再试一次。`
              : "知乎登录没有完成，可以再试一次。"
          );
        }
      })
      .catch(() => {
        setAuth(null);
        if (loginStatus === "failed") {
          setNotice("知乎登录没有完成，可以再试一次。");
        }
      })
      .finally(() => setAuthReady(true));
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    fetchTopics().then(setTopics).catch(() => setTopics(null));
    fetchHealth()
      .then(setHealth)
      .catch(() => setHealth(null))
      .finally(() => setHealthReady(true));
  }, []);

  // 弹窗打开时锁定背景滚动
  useEffect(() => {
    if (!duelOpen && !shareOpen && !loginPrompt) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [duelOpen, shareOpen, loginPrompt]);

  // 非流式（云函数）模式下提供阶段节奏提示 + 耗时秒数，避免等待 20-50s 时像卡死
  useEffect(() => {
    if (!loading) {
      setElapsedSec(0);
      return;
    }
    const started = Date.now();
    const tick = setInterval(() => {
      const sec = Math.floor((Date.now() - started) / 1000);
      setElapsedSec(sec);
      if (health?.streaming === false) {
        if (sec === 8) {
          setProgress(["已按年份切好时间窗，知乎直答正在提炼每年的主流答案与阵营…"]);
        } else if (sec === 22) {
          setProgress(["正在计算共识度曲线并生成「今年还怎么用」决策卡…"]);
        } else if (sec === 38) {
          setProgress(["快好了，正在装配年轮与原文证据链…"]);
        }
      }
    }, 1000);
    return () => clearInterval(tick);
  }, [loading, health?.streaming]);

  const cancelRun = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    setLoading(false);
  }, []);

  const run = useCallback(async (nextTopic: string, { pushHistory = true }: { pushHistory?: boolean } = {}) => {
    const trimmed = nextTopic.trim().slice(0, 40);
    if (!trimmed) return;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    setProgress([
      health?.streaming === false
        ? "正在逐年检索最近十年的知乎回答与全网观点…"
        : "正在检索知乎站内与全网内容…"
    ]);
    try {
      const data = await generateRings(
        trimmed,
        (event) => {
          const line = describe(event);
          if (line) setProgress((previous) => (previous[previous.length - 1] === line ? previous : [...previous, line]));
        },
        { streaming: health?.streaming !== false, signal: controller.signal }
      );
      if (controller.signal.aborted) return;
      // 没有任何年份内容时不要切到年轮页（那里会是一整屏空白），留在落地页说清楚
      if (!data.years?.length) {
        throw new Error("这个话题没找到带时间的内容，换一个更常见的说法试试（例如「考研值得吗」）");
      }
      setResult(data);
      setTopic(trimmed);
      setSelectedYear(data.years[data.years.length - 1]?.year ?? null);
      setSelectedStance(null);
      setView("rings");
      try {
        const nextUrl = new URL(window.location.href);
        if (nextUrl.searchParams.get("topic") !== trimmed) {
          nextUrl.searchParams.set("topic", trimmed);
          if (pushHistory) window.history.pushState({ topic: trimmed }, "", nextUrl.toString());
          else window.history.replaceState({ topic: trimmed }, "", nextUrl.toString());
        }
      } catch {
        /* 忽略 */
      }
      if (new URLSearchParams(window.location.search).get("duel") === "1") setDuelOpen(true);
      try {
        const key = "rings:recent";
        const list: string[] = JSON.parse(window.localStorage.getItem(key) ?? "[]");
        const next = [trimmed, ...list.filter((entry) => entry !== trimmed)].slice(0, 6);
        window.localStorage.setItem(key, JSON.stringify(next));
      } catch {
        /* 隐私模式下 localStorage 不可用，忽略即可 */
      }
    } catch (err) {
      if (err instanceof CancelledError) return;
      setError(err instanceof Error ? err.message : "生成失败，请换一个话题再试");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }, [health?.streaming]);

  const runPersonal = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    setProgress(["正在读取你在知乎的公开创作与收藏记录…"]);
    try {
      const data = await generatePersonalRings({ signal: controller.signal });
      if (controller.signal.aborted) return;
      if (!data.years?.length) {
        throw new Error("你的账号暂无带时间的公开创作或收藏，可以先输入任意话题体验十年年轮");
      }
      setResult(data);
      setTopic(data.topic);
      setSelectedYear(data.years[data.years.length - 1]?.year ?? null);
      setSelectedStance(null);
      setView("rings");
    } catch (err) {
      if (err instanceof CancelledError) return;
      if (err instanceof ApiError && err.status === 401) {
        setLoginPrompt({ mode: "personal", topic: "" });
        return;
      }
      setError(err instanceof Error ? err.message : "个人年轮生成失败，请稍后再试");
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }, []);

  // 深链：/?topic=xxx 直接生成并展示年轮；或 OAuth 登录确认生效后自动续跑之前输入的话题 / 个人年轮
  useEffect(() => {
    if (!healthReady || !authReady || deepLinkRanRef.current) return;
    const params = new URLSearchParams(window.location.search);
    const preset = params.get("topic");
    if (preset && preset.trim()) {
      deepLinkRanRef.current = true;
      setInput(preset.trim());
      void run(preset, { pushHistory: false });
      return;
    }
    if (loginReturnRef.current.status === "ok" && auth?.loggedIn) {
      try {
        const pendingMode = window.sessionStorage.getItem("rings:pendingMode");
        if (pendingMode === "me") {
          window.sessionStorage.removeItem("rings:pendingMode");
          deepLinkRanRef.current = true;
          void runPersonal();
          return;
        }
        const pending = window.sessionStorage.getItem("rings:pendingTopic");
        if (pending && pending.trim()) {
          window.sessionStorage.removeItem("rings:pendingTopic");
          deepLinkRanRef.current = true;
          setInput(pending.trim());
          void run(pending.trim(), { pushHistory: true });
        }
      } catch {
        /* 隐私模式忽略 */
      }
    }
  }, [healthReady, authReady, auth?.loggedIn, run, runPersonal]);

  /** 用户主动发起提问：若已启用 OAuth 且未登录（也未选过游客继续），先弹出登录引导 */
  const requestRun = useCallback(
    (nextTopic: string) => {
      const trimmed = nextTopic.trim().slice(0, 40);
      if (!trimmed) return;
      const oauthEnabled = Boolean(auth && (auth.configured || auth.mock));
      let guestSkipped = false;
      try {
        guestSkipped = window.sessionStorage.getItem("rings:guestSkipped") === "1";
      } catch {
        guestSkipped = false;
      }
      if (oauthEnabled && !auth?.loggedIn && !guestSkipped) {
        setLoginPrompt({ mode: "topic", topic: trimmed });
        return;
      }
      void run(trimmed);
    },
    [auth, run]
  );

  const requestPersonal = useCallback(() => {
    if (auth?.loggedIn && auth.canBuildPersonal !== false) {
      void runPersonal();
      return;
    }
    setLoginPrompt({ mode: "personal", topic: "" });
  }, [auth, runPersonal]);

  const handleOAuthRedirect = useCallback(() => {
    if (loginPrompt) {
      try {
        if (loginPrompt.mode === "personal") {
          window.sessionStorage.setItem("rings:pendingMode", "me");
          window.sessionStorage.removeItem("rings:pendingTopic");
        } else if (loginPrompt.topic) {
          window.sessionStorage.setItem("rings:pendingTopic", loginPrompt.topic);
          window.sessionStorage.removeItem("rings:pendingMode");
        }
      } catch {
        /* 忽略 */
      }
    }
    window.location.href = "/api/auth/zhihu/start";
  }, [loginPrompt]);

  const handleContinueGuest = useCallback(() => {
    const target = loginPrompt?.mode === "topic" ? loginPrompt.topic : null;
    setLoginPrompt(null);
    try {
      window.sessionStorage.setItem("rings:guestSkipped", "1");
    } catch {
      /* 忽略 */
    }
    if (target) void run(target);
  }, [loginPrompt, run]);

  // 浏览器前进/后退：回到无 topic 的 URL 时切回首屏，回到旧 topic 时重新加载
  useEffect(() => {
    const onPopState = () => {
      const nextTopic = new URLSearchParams(window.location.search).get("topic")?.trim();
      if (!nextTopic) {
        abortRef.current?.abort();
        setView("landing");
      } else if (nextTopic !== topic) {
        setInput(nextTopic);
        void run(nextTopic, { pushHistory: false });
      }
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [topic, run]);

  const goLanding = useCallback(() => {
    setView("landing");
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete("topic");
      nextUrl.searchParams.delete("verdict");
      nextUrl.searchParams.delete("duel");
      window.history.pushState(null, "", nextUrl.toString());
    } catch {
      /* 忽略 */
    }
  }, []);

  const years = result?.years ?? [];
  const currentIndex = useMemo(
    () => Math.max(0, years.findIndex((year) => year.year === selectedYear)),
    [years, selectedYear]
  );
  const currentYear = years[currentIndex];

  // 键盘 ← / →（或 ↑ / ↓）逐年切换年轮，演示时比鼠标点细环更稳
  useEffect(() => {
    if (view !== "rings" || duelOpen || shareOpen || years.length < 2) return;
    const onKeyDown = (event: KeyboardEvent) => {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        event.preventDefault();
        const prev = Math.max(0, currentIndex - 1);
        setSelectedYear(years[prev].year);
        setSelectedStance(null);
      } else if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        event.preventDefault();
        const next = Math.min(years.length - 1, currentIndex + 1);
        setSelectedYear(years[next].year);
        setSelectedStance(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [view, duelOpen, shareOpen, years, currentIndex]);

  const warnings = useMemo(() => {
    if (!result) return [];
    const list = [...(result.meta.warnings ?? [])];
    if (result.meta.source === "mock") list.unshift("当前展示的是内置演示样本，配置 Access Secret 后会替换为真实社区内容");
    if (result.meta.aiFailed) list.push("知乎直答提炼不可用，本页观点阵营由规则综合生成");
    return [...new Set(list)];
  }, [result]);

  return (
    <div className={`app view-${view}`}>
      <div className="app-grain" aria-hidden="true" />

      {notice && <div className="toast">{notice}</div>}

      {view === "landing" && (
        <>
          <div className="auth-slot">
            <AuthButton auth={auth} onChange={setAuth} />
            <ThemeToggle theme={theme} onToggle={() => setTheme(theme === "dark" ? "amber" : "dark")} />
          </div>
          {/* 热榜弹幕：点一条就直接生成那个话题的年轮 */}
          <DanmakuLayer
            items={topics?.hot ?? []}
            paused={loading || Boolean(loginPrompt)}
            onSelect={(item) => {
              // 热榜标题在服务端被截断过，检索要用完整标题，别把「…」带进搜索
              const query = (item.full ?? item.topic).replace(/…$/, "");
              setInput(query);
              requestRun(query);
            }}
          />
          <Landing
            value={input}
            onChange={setInput}
            onSubmit={requestRun}
            onPersonal={requestPersonal}
            canPersonal={Boolean(auth && (auth.configured || auth.mock))}
            onCancel={cancelRun}
            topics={topics}
            loading={loading}
            elapsedSec={elapsedSec}
            progress={progress}
            error={error}
            dataSource={health?.dataSource}
          />
          <LoginModal
            open={Boolean(loginPrompt)}
            mode={loginPrompt?.mode}
            topic={loginPrompt?.topic ?? ""}
            onLogin={handleOAuthRedirect}
            onContinueGuest={handleContinueGuest}
            onClose={() => setLoginPrompt(null)}
          />
        </>
      )}

      {view === "rings" && result && currentYear && (
        <>
          <header className="topbar">
            <button type="button" className="brand" onClick={goLanding}>
              <span className="brand-mark" aria-hidden="true">
                <svg viewBox="0 0 32 32" fill="none">
                  <circle cx="16" cy="16" r="13" stroke="currentColor" strokeWidth="1.2" opacity="0.5" />
                  <circle cx="16" cy="16" r="9" stroke="currentColor" strokeWidth="1.6" />
                  <circle cx="16" cy="16" r="5" stroke="currentColor" strokeWidth="2" />
                </svg>
              </span>
              <strong>知乎年轮</strong>
            </button>

            <div className="topbar-center">
              <i
                className={`status-dot ${result.meta.source}`}
                title={result.meta.source === "live" ? "真实接口" : "演示样本"}
                aria-label={result.meta.source === "live" ? "真实接口" : "演示样本"}
              />
              <span className="topbar-topic">{result.topic}</span>
            </div>

            <div className="topbar-right">
              <ThemeToggle theme={theme} onToggle={() => setTheme(theme === "dark" ? "amber" : "dark")} />
              <AuthButton auth={auth} onChange={setAuth} />
              <button type="button" className="button button-ghost" onClick={() => setShareOpen(true)}>
                分享卡
              </button>
              <button type="button" className="button button-ghost" onClick={goLanding}>
                换个话题
              </button>
            </div>
          </header>

          {warnings.length > 0 && (
            <div className="warnings">
              {warnings.map((warning) => (
                <span key={warning}>{warning}</span>
              ))}
            </div>
          )}

          <main className="studio">
            <section className="stage">
              <RingChart
                result={result}
                selectedYear={selectedYear}
                selectedStance={selectedStance}
                onSelect={(year, stanceKey) => {
                  setSelectedYear(year);
                  setSelectedStance((previous) => (stanceKey ? (previous === stanceKey ? null : stanceKey) : null));
                }}
              />
            </section>

            <aside className={`panel${sheetOpen ? " is-open" : ""}`}>
              <button
                type="button"
                className="sheet-handle"
                aria-label={sheetOpen ? "收起详情" : "展开详情"}
                onClick={() => setSheetOpen((previous) => !previous)}
              />
              <span className="sheet-peek">{currentYear.headline}</span>
              <DetailPanel
                result={result}
                year={currentYear}
                index={currentIndex}
                selectedStance={selectedStance}
                onSelectStance={setSelectedStance}
                onOpenDuel={() => setDuelOpen(true)}
              />
            </aside>
          </main>

          <VerdictBar
            advice={result.advice}
            onJumpYear={(year) => {
              setSelectedYear(year);
              setSelectedStance(null);
            }}
          />

          <Suspense fallback={null}>
            {duelOpen && (
              <DuelModal
                open={duelOpen}
                topic={result.topic}
                personal={Boolean(result.meta.personal)}
                years={result.years}
                initialA={result.fromYear}
                initialB={result.toYear}
                onClose={() => setDuelOpen(false)}
              />
            )}

            {shareOpen && (
              <ShareCard
                open={shareOpen}
                topic={result.topic}
                personal={Boolean(result.meta.personal)}
                year={selectedYear}
                onClose={() => setShareOpen(false)}
              />
            )}
          </Suspense>
        </>
      )}
    </div>
  );
}
