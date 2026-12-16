/**
 * Animated audio waveform bars.
 *
 * Props:
 *  - active: boolean — whether to animate
 *  - barCount: number of bars (default 5)
 *  - className: extra wrapper classes
 */
export default function WaveformVisualizer({ active = false, barCount = 5, className = '' }) {
  return (
    <>
      <style>{`
        @keyframes waveBar {
          0%, 100% { height: 8px; }
          50% { height: var(--wave-max, 28px); }
        }
      `}</style>

      <div className={`flex items-end gap-[3px] ${className}`}>
        {Array.from({ length: barCount }).map((_, i) => {
          // Each bar gets a slightly different max height and delay for organic feel
          const maxH = 18 + Math.round(Math.sin(i * 1.3) * 10 + 10);
          const delay = (i * 0.12).toFixed(2);
          return (
            <div
              key={i}
              className="w-[4px] rounded-full bg-gradient-to-t from-purple-600 to-blue-400 transition-all duration-200"
              style={{
                height: active ? undefined : '8px',
                '--wave-max': `${maxH}px`,
                animation: active
                  ? `waveBar ${0.6 + i * 0.08}s ease-in-out ${delay}s infinite`
                  : 'none',
                minHeight: '8px',
              }}
            />
          );
        })}
      </div>
    </>
  );
}
