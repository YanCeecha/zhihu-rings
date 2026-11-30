import { useCallback, useEffect, useMemo, useState } from "react";
import { fetchHealth, fetchTopics, generateRings } from "./api";
import Landing from "./components/Landing";
import DanmakuLayer from "./components/DanmakuLayer";
import RingChart from "./components/RingChart";
import DetailPanel from "./components/DetailPanel";
import DuelModal from "./components/DuelModal";
import VerdictBar from "./components/VerdictBar";
import ShareCard from "./components/ShareCard";
import AuthButton from "./components/AuthButton";
import ThemeToggle from "./components/ThemeToggle";
import type { AuthState } from "./components/AuthButton";
import type { ProgressEvent, RingResult, TopicGroup } from "./types";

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
  const [progress, setProgress] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [topics, setTopics] = useState<TopicGroup | null>(null);
  const [health, setHealth] = useState<{ dataSource: string; streaming?: boolean } | null>(null);
  const [selectedYear, setSelectedYear] = useState<number | null>(null);
  const [selectedStance, setSelectedStance] = useState<string | null>(null);
  const [duelOpen, setDuelOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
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
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("login") === "failed") setNotice("知乎登录没有完成，可以再试一次。");
    if (params.get("login") === "ok") setNotice("已用知乎账号登录。");
    fetch("/api/auth/status")
      .then((response) => response.json())
      .then(setAuth)
      .catch(() => setAuth(null));
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  useEffect(() => {
    fetchTopics().then(setTopics).catch(() => setTopics(null));
    fetchHealth().then(setHealth).catch(() => setHealth(null));
  }, []);

  const run = useCallback(async (nextTopic: string) => {
    const trimmed = nextTopic.trim().slice(0, 40);
    if (!trimmed) return;
    setLoading(true);
    setError(null);
    setProgress([
      health?.streaming === false
        ? "云函数模式下一次性生成，约 20—40 秒，请不要关闭页面…"
        : "正在检索知乎站内与全网内容…"
    ]);
    try {
      const data = await generateRings(
        trimmed,
        (event) => {
          const line = describe(event);
          if (line) setProgress((previous) => (previous[previous.length - 1] === line ? previous : [...previous, line]));
        },
        { streaming: health?.streaming !== false }
      );
      // 没有任何年份内容时不要切到年轮页（那里会是一整屏空白），留在落地页说清楚
      if (!data.years?.length) {
        throw new Error("这个话题没找到带时间的内容，换一个更常见的说法试试（例如「考研值得吗」）");
      }
      setResult(data);
      setTopic(trimmed);
      setSelectedYear(data.years[data.years.length - 1]?.year ?? null);
      setSelectedStance(null);
      setView("rings");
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
      setError(err instanceof Error ? err.message : "生成失败，请换一个话题再试");
    } finally {
      setLoading(false);
    }
  }, [health?.streaming]);

  // 深链：/?topic=xxx 直接生成并展示年轮，方便分享与评委直接打开
  useEffect(() => {
    const preset = new URLSearchParams(window.location.search).get("topic");
    if (preset && preset.trim()) {
      setInput(preset.trim());
      void run(preset);
    }
  }, [run]);

  const years = result?.years ?? [];
  const currentIndex = useMemo(
    () => Math.max(0, years.findIndex((year) => year.year === selectedYear)),
    [years, selectedYear]
  );
  const currentYear = years[currentIndex];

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
            paused={loading}
            onSelect={(item) => {
              // 热榜标题在服务端被截断过，检索要用完整标题，别把「…」带进搜索
              const query = (item.full ?? item.topic).replace(/…$/, "");
              setInput(query);
              void run(query);
            }}
          />
          <Landing
            value={input}
            onChange={setInput}
            onSubmit={run}
            topics={topics}
            loading={loading}
            progress={progress}
            error={error}
            dataSource={health?.dataSource}
          />
        </>
      )}

      {view === "rings" && result && currentYear && (
        <>
          <header className="topbar">
            <button type="button" className="brand" onClick={() => setView("landing")}>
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
              <button type="button" className="button button-ghost" onClick={() => setView("landing")}>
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

          <DuelModal
            open={duelOpen}
            topic={result.topic}
            years={result.years}
            initialA={result.fromYear}
            initialB={result.toYear}
            onClose={() => setDuelOpen(false)}
          />

          <ShareCard
            open={shareOpen}
            topic={result.topic}
            year={selectedYear}
            onClose={() => setShareOpen(false)}
          />
        </>
      )}
    </div>
  );
}
