type Props = {
  theme: "dark" | "amber";
  onToggle: () => void;
};

export default function ThemeToggle({ theme, onToggle }: Props) {
  const next = theme === "dark" ? "琥珀" : "暗黑";
  return (
    <button
      type="button"
      className="theme-toggle"
      onClick={onToggle}
      aria-label={`切换到${next}主题`}
      title={`切换到${next}主题`}
    >
      {theme === "dark" ? (
        // 月亮 → 点了变琥珀（暖）
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <path
            d="M15.5 12.2a6.2 6.2 0 0 1-7.7-7.7 6.6 6.6 0 1 0 7.7 7.7Z"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      ) : (
        // 太阳 → 点了变暗黑
        <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
          <circle cx="10" cy="10" r="3.6" stroke="currentColor" strokeWidth="1.4" />
          <path
            d="M10 2.4v1.6M10 16v1.6M2.4 10h1.6M16 10h1.6M4.6 4.6l1.1 1.1M14.3 14.3l1.1 1.1M15.4 4.6l-1.1 1.1M5.7 14.3l-1.1 1.1"
            stroke="currentColor"
            strokeWidth="1.4"
            strokeLinecap="round"
          />
        </svg>
      )}
    </button>
  );
}
