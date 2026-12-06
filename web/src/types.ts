export type Evidence = {
  id: string;
  title: string;
  excerpt: string;
  url: string;
  author: string;
  votes: number;
  comments: number;
  authority: number;
  time: number | null;
  type: string;
  source: "zhihu" | "web";
};

export type Stance = {
  key: string;
  label: string;
  color: string;
  share: number;
  claim: string;
  evidence: Evidence[];
};

export type YearRing = {
  year: number;
  headline: string;
  dominant: string;
  consensus: number;
  shift: string;
  stances: Stance[];
  count: number;
  avgVotes: number;
  isTurningPoint?: boolean;
  generatedBy?: string;
};

export type TurningPoint = { year: number; note: string };

/** 决策卡：把十年共识翻译成「今年还怎么用」的四段判断（规则版/直答版同构） */
export type AdviceItem = { text: string; note?: string };

export type Advice = {
  question: string;
  expired: AdviceItem[];
  stillTrue: AdviceItem[];
  tension: string;
  move: string;
  generatedBy: "zhida" | "rule";
  basis?: {
    fromYear: number;
    toYear: number;
    years: number;
    consensus: number;
    turningPoints: number[];
  } | null;
};

export type RingResult = {
  topic: string;
  fromYear: number;
  toYear: number;
  summary: string;
  turningPoints: TurningPoint[];
  years: YearRing[];
  evidence: Evidence[];
  advice?: Advice | null;
  meta: {
    source: "live" | "mock";
    personal?: boolean;
    generatedAt: string;
    model: string | null;
    aiFailed: boolean;
    warnings: string[];
    stats: {
      items: number;
      years: number;
      zhihuItems: number;
      webItems: number;
      contentItems?: number;
      collectionItems?: number;
    };
  };
  cache?: string;
};

export type TopicGroup = {
  source: string;
  curated: { topic: string; hint: string }[];
  hot: { topic: string; hint: string; full?: string }[];
};

export type ProgressEvent = {
  type: string;
  [key: string]: unknown;
};

export type DuelResult = {
  topic: string;
  yearA: number;
  yearB: number;
  a: string;
  b: string;
  whatChanged: string;
  oneLine: string;
  generatedBy: string;
};
