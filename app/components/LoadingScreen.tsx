interface LoadingScreenProps {
  progress: number; // 0..100
  statusText: string;
  fadingOut: boolean;
}

const SPARKLES = [
  { left: "12%", top: "18%", delay: "0s", size: 3 },
  { left: "84%", top: "14%", delay: "0.9s", size: 4 },
  { left: "26%", top: "76%", delay: "1.6s", size: 3 },
  { left: "78%", top: "72%", delay: "0.4s", size: 3 },
  { left: "48%", top: "10%", delay: "1.2s", size: 4 },
  { left: "90%", top: "48%", delay: "2.1s", size: 2 },
  { left: "10%", top: "52%", delay: "1.8s", size: 2 },
  { left: "64%", top: "86%", delay: "0.7s", size: 3 },
];

export default function LoadingScreen({
  progress,
  statusText,
  fadingOut,
}: LoadingScreenProps) {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));

  return (
    <div
      className={`preload-overlay ${fadingOut ? "preload-fade-out" : ""}`}
      role="status"
      aria-live="polite"
      aria-busy={!fadingOut}
    >
      <div className="preload-ambient" aria-hidden="true">
        {SPARKLES.map((s, i) => (
          <span
            key={i}
            className="preload-sparkle"
            style={{
              left: s.left,
              top: s.top,
              width: `${s.size}px`,
              height: `${s.size}px`,
              animationDelay: s.delay,
            }}
          />
        ))}
      </div>

      <div className="preload-card">
        <div className="preload-emblem" aria-hidden="true">
          <svg viewBox="0 0 80 88" className="preload-tree-svg">
            <defs>
              <linearGradient id="goldGrad" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#fff7d6" />
                <stop offset="50%" stopColor="#f3cf7a" />
                <stop offset="100%" stopColor="#b88928" />
              </linearGradient>
            </defs>
            {/* Star topper */}
            <path
              d="M40 4 L43 12 L51 12.5 L44.8 17.6 L46.8 25.5 L40 21 L33.2 25.5 L35.2 17.6 L29 12.5 L37 12 Z"
              fill="url(#goldGrad)"
              className="preload-star"
            />
            {/* Minimalist layered tree */}
            <path
              d="M40 25 L55 44 H47 L61 60 H51 L66 75 H14 L29 60 H19 L33 44 H25 Z"
              fill="none"
              stroke="url(#goldGrad)"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <line
              x1="40"
              y1="75"
              x2="40"
              y2="83"
              stroke="url(#goldGrad)"
              strokeWidth="2.4"
              strokeLinecap="round"
            />
            {/* Tiny ornament dots */}
            <circle cx="35" cy="40" r="1.7" fill="#fff3c4" />
            <circle cx="46" cy="52" r="1.9" fill="#ffe296" />
            <circle cx="31" cy="64" r="1.8" fill="#fff3c4" />
            <circle cx="49" cy="68" r="1.7" fill="#ffe296" />
          </svg>
        </div>

        <h1 className="preload-title">圣诞快乐</h1>
        <svg
          className="preload-lights"
          viewBox="0 0 360 56"
          role="progressbar"
          aria-label="加载进度"
          aria-valuenow={clamped}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <path d="M10 7 Q180 55 350 7" fill="none" stroke="#738699" />
          {Array.from({ length: 17 }, (_, i) => {
            const t = i / 16;
            const lit = clamped >= ((i + 1) * 100) / 17;
            return (
              <g key={i} transform={`translate(${10 + t * 340} ${7 + 96 * t * (1-t)}) rotate(${(0.5-t)*32})`}>
                <rect x="-2.5" y="-1" width="5" height="6" rx="1" fill="#ae9163" />
                <ellipse className={lit ? "bulb lit" : "bulb"} cy="10" rx="3.8" ry="6" />
              </g>
            );
          })}
        </svg>
        <div className="preload-caption">
          <span>{statusText}</span>
          <span className="preload-percent">{clamped}%</span>
        </div>
      </div>
    </div>
  );
}
