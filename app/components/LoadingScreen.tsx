interface LoadingStep {
  key: string;
  label: string;
  ready: boolean;
}

interface LoadingScreenProps {
  progress: number; // 0..100
  statusText: string;
  steps: LoadingStep[];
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
  steps,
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
          <div className="preload-emblem-glow" />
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

        <h1 className="preload-title">Merry Christmas</h1>
        <p className="preload-subtitle">小秋秋 · 正在点亮冬夜圣诞树</p>

        <div className="preload-meter-header">
          <span className="preload-status-text">{statusText}</span>
          <span className="preload-percent">{clamped}%</span>
        </div>

        <div
          className="preload-bar-track"
          role="progressbar"
          aria-valuenow={clamped}
          aria-valuemin={0}
          aria-valuemax={100}
        >
          <div className="preload-bar-fill" style={{ width: `${clamped}%` }}>
            <span className="preload-bar-shimmer" />
          </div>
          {clamped > 2 && clamped < 100 && (
            <span
              className="preload-bar-dot"
              style={{ left: `${clamped}%` }}
              aria-hidden="true"
            />
          )}
        </div>

        <div className="preload-steps">
          {steps.map((step) => (
            <div
              key={step.key}
              className={`preload-step-pill ${step.ready ? "is-ready" : ""}`}
            >
              <span className="preload-step-icon" aria-hidden="true">
                {step.ready ? "✓" : "◌"}
              </span>
              <span>{step.label}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
