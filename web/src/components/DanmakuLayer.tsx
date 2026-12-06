import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type DanmakuItem = {
  topic: string;
  hint?: string;
  /** 服务端保留的完整标题；展示用 topic（可能已截断），检索用 full */
  full?: string;
};

type Props = {
  items: DanmakuItem[];
  onSelect: (item: DanmakuItem) => void;
  /** 生成中等场景下挂起弹幕，避免和等待层抢注意力 */
  paused?: boolean;
};

/** 单条弹幕的运行时状态：轨道、出发时间、速度都在这里定好，渲染层只负责读 */
type Flight = {
  /** 自增 key：同一条热榜会被循环复用，用 flightId 区分每一次出场 */
  flightId: number;
  item: DanmakuItem;
  track: number;
  speed: number;
  /** 本条弹幕的动画时长（秒），由距离 / 速度算出 */
  duration: number;
  /** 本条弹幕的像素宽度，用于精确计算「完全离开视口」的时刻 */
  width: number;
};

const TRACK_HEIGHT = 40;
const EDGE_RATIO = 0.15; // 上下各留 15% 不铺弹幕
const SPEED_MIN = 90;
const SPEED_MAX = 130;
const MAX_CHARS = 30;
const MOBILE_BREAKPOINT = 768;
const GAP = 48; // 同轨相邻两条之间的安全间距（px）
const LAUNCH_INTERVAL = 900; // 全局发车间隔（ms），控制同屏弹幕密度

const clip = (text: string) => (text.length > MAX_CHARS ? `${text.slice(0, MAX_CHARS)}…` : text);

export default function DanmakuLayer({ items, onSelect, paused = false }: Props) {
  const [flights, setFlights] = useState<Flight[]>([]);
  const [hovering, setHovering] = useState(false);
  const [pulseId, setPulseId] = useState<number | null>(null);

  // 这两个开关决定「渲染弹幕」还是「降级成静态列表」
  const [narrow, setNarrow] = useState(
    () => typeof window !== "undefined" && window.innerWidth < MOBILE_BREAKPOINT
  );
  const [vh, setVh] = useState(() => (typeof window !== "undefined" ? window.innerHeight : 800));
  const [tabHidden, setTabHidden] = useState(() => typeof document !== "undefined" && document.hidden);
  const [reduceMotion, setReduceMotion] = useState(
    () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );

  const layerRef = useRef<HTMLDivElement | null>(null);
  const loopRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  /** 每条轨道下一次可发车的时间戳（ms），保证同轨不重叠 */
  const nextFreeAtRef = useRef<number[]>([]);
  /** 每条轨道上一条弹幕的运行参数，用于「后车不追上前车」的追及判定 */
  const lastOnTrackRef = useRef<({ start: number; speed: number; width: number } | null)[]>([]);
  /** 全局发车节流：避免多条轨道同时空闲时一帧之内批量涌出 */
  const nextLaunchAtRef = useRef(0);
  /** 轮询到弹幕池的第几条，播完从头再来 */
  const cursorRef = useRef(0);
  const flightSeqRef = useRef(0);
  const trackCountRef = useRef(1);

  useEffect(() => {
    const onResize = () => {
      setNarrow(window.innerWidth < MOBILE_BREAKPOINT);
      setVh(window.innerHeight);
    };
    const onVisibility = () => setTabHidden(document.hidden);
    const motionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
    const onMotion = (event: MediaQueryListEvent) => setReduceMotion(event.matches);
    window.addEventListener("resize", onResize);
    document.addEventListener("visibilitychange", onVisibility);
    motionQuery.addEventListener("change", onMotion);
    return () => {
      window.removeEventListener("resize", onResize);
      document.removeEventListener("visibilitychange", onVisibility);
      motionQuery.removeEventListener("change", onMotion);
    };
  }, []);

  const disabled = narrow || reduceMotion || items.length === 0;

  /** 按视口高度切轨道，上下各去掉 15% */
  const layout = useMemo(() => {
    const usable = vh * (1 - EDGE_RATIO * 2);
    return { top: vh * EDGE_RATIO, tracks: Math.max(1, Math.floor(usable / TRACK_HEIGHT)) };
  }, [vh]);

  useEffect(() => {
    trackCountRef.current = layout.tracks;
    nextFreeAtRef.current = new Array(layout.tracks).fill(0);
    lastOnTrackRef.current = new Array(layout.tracks).fill(null);
  }, [layout.tracks]);

  /** 调度循环：用低频定时器代替 60fps rAF 空转，标签页切到后台时自动暂停 */
  useEffect(() => {
    if (disabled || paused || tabHidden) return;

    const viewportWidth = () => window.innerWidth;

    const tick = () => {
      const now = performance.now();
      const tracks = trackCountRef.current;

      // 全局节流：每次只发一条，控制同屏密度
      if (now >= nextLaunchAtRef.current) {
        const speed = SPEED_MIN + Math.random() * (SPEED_MAX - SPEED_MIN);
        const width = viewportWidth();
        const item = items[cursorRef.current % items.length];
        // 估算文本宽度：14px 中文约 14px/字，加上胶囊内边距
        const estimated = clip(item.topic).length * 14 + 44;

        /**
         * 能否在 now 发车：
         * 1) 前车尾部必须已经离开起点（否则一出生就压着前车）
         * 2) 后车不能在前车离场前追上它——同轨速度不同时必须做追及判定
         */
        const canLaunch = (track: number) => {
          if ((nextFreeAtRef.current[track] ?? 0) > now) return false;
          const prev = lastOnTrackRef.current[track];
          if (!prev) return true;
          if (speed <= prev.speed) return true; // 追不上，安全

          // 以 now 为 0 点，t 秒后：
          //   前车尾部 x = width - prev.speed * (elapsed + t) - prev.width
          //   后车头部 x = width - speed * t
          // 要求整段共存期间 selfHead + GAP <= prevTail；速度差恒定，差值单调递减，
          // 只需检查前车完全离场那一刻。
          const elapsed = (now - prev.start) / 1000;
          const prevGoneAt = (width + prev.width) / prev.speed - elapsed;
          if (prevGoneAt <= 0) return true;
          const prevTail = width - prev.speed * (elapsed + prevGoneAt) - prev.width;
          const selfHead = width - speed * prevGoneAt;
          return selfHead + GAP <= prevTail;
        };

        // 找出当前可发车的轨道，随机挑一条
        const free: number[] = [];
        for (let i = 0; i < tracks; i += 1) {
          if (canLaunch(i)) free.push(i);
        }

        if (free.length > 0) {
          const track = free[Math.floor(Math.random() * free.length)];
          cursorRef.current = (cursorRef.current + 1) % items.length;

          const distance = width + estimated;
          const duration = distance / speed;

          const flightId = flightSeqRef.current++;
          setFlights((previous) => [...previous, { flightId, item, track, speed, duration, width: estimated }]);

          // 关键：下一条必须等这条「完全离开起点」之后再发，再加一点安全间距
          const clearTime = ((estimated + GAP) / speed) * 1000;
          nextFreeAtRef.current[track] = now + clearTime;
          lastOnTrackRef.current[track] = { start: now, speed, width: estimated };
          nextLaunchAtRef.current = now + LAUNCH_INTERVAL;

          // 出视口后回收 DOM，池子靠 cursor 循环，不会无限增长
          const timer = setTimeout(() => {
            timersRef.current.delete(timer);
            setFlights((previous) => previous.filter((flight) => flight.flightId !== flightId));
          }, duration * 1000 + 200);
          timersRef.current.add(timer);
        }
      }
    };

    tick();
    loopRef.current = setInterval(tick, 300);
    return () => {
      if (loopRef.current !== null) clearInterval(loopRef.current);
      loopRef.current = null;
    };
  }, [disabled, paused, tabHidden, items]);

  // 卸载 / 停用时清空所有定时器与在飞弹幕
  useEffect(() => {
    if (!disabled && !paused) return;
    timersRef.current.forEach((timer) => clearTimeout(timer));
    timersRef.current.clear();
    setFlights([]);
  }, [disabled, paused]);

  useEffect(
    () => () => {
      timersRef.current.forEach((timer) => clearTimeout(timer));
      timersRef.current.clear();
      if (loopRef.current !== null) clearInterval(loopRef.current);
    },
    []
  );

  const handleSelect = useCallback(
    (flight: Flight) => {
      setPulseId(flight.flightId);
      const timer = setTimeout(() => {
        timersRef.current.delete(timer);
        setPulseId((current) => (current === flight.flightId ? null : current));
      }, 520);
      timersRef.current.add(timer);
      onSelect(flight.item);
    },
    [onSelect]
  );

  if (narrow || items.length === 0) return null;

  // 降级：减少动态效果时给一个右下角静态可滚动列表，信息不丢
  if (reduceMotion) {
    return (
      <aside className="danmaku-fallback" aria-label="知乎热榜">
        <div className="danmaku-fallback-head">知乎热榜</div>
        <ul>
          {items.map((item) => (
            <li key={item.topic}>
              <button type="button" onClick={() => onSelect(item)} title={item.topic}>
                {clip(item.topic)}
              </button>
            </li>
          ))}
        </ul>
      </aside>
    );
  }

  return (
    <div
      ref={layerRef}
      className={`danmaku-layer${hovering ? " is-hovering" : ""}`}
      onMouseEnter={() => setHovering(true)}
      onMouseLeave={() => setHovering(false)}
    >
      {flights.map((flight) => (
        <button
          key={flight.flightId}
          type="button"
          className={`danmaku-item${pulseId === flight.flightId ? " is-pulse" : ""}`}
          style={{
            top: `${layout.top + flight.track * TRACK_HEIGHT}px`,
            ["--fly" as string]: `${flight.duration}s`
          }}
          title={flight.item.topic}
          tabIndex={-1}
          onClick={() => handleSelect(flight)}
        >
          {clip(flight.item.topic)}
        </button>
      ))}
    </div>
  );
}
