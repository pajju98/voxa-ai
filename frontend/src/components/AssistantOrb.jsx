import { useMemo } from 'react';

/**
 * Animated AI orb that represents the assistant's current state.
 *
 * Props:
 *  - state: 'idle' | 'listening' | 'processing' | 'speaking' | 'error'
 *  - size: 'sm' (60px, header) | 'lg' (120px, welcome)
 */
export default function AssistantOrb({ state = 'idle', size = 'lg' }) {
  const px = size === 'sm' ? 60 : 120;

  // Pick animation class strings based on state
  const animationStyle = useMemo(() => {
    switch (state) {
      case 'listening':
        return {
          outer: 'animate-[orbPulsefast_0.8s_ease-in-out_infinite]',
          ring: 'opacity-60 animate-[orbRing_1.2s_ease-out_infinite]',
          glow: '0 0 40px 10px rgba(124,58,237,0.5), 0 0 80px 20px rgba(59,130,246,0.3)',
        };
      case 'processing':
        return {
          outer: 'animate-[orbSpin_2s_linear_infinite]',
          ring: 'opacity-40 animate-[orbRing_1.5s_ease-out_infinite]',
          glow: '0 0 30px 8px rgba(124,58,237,0.4), 0 0 60px 15px rgba(59,130,246,0.25)',
        };
      case 'speaking':
        return {
          outer: 'animate-[orbSpeak_1s_ease-in-out_infinite]',
          ring: 'opacity-50 animate-[orbRing_1.8s_ease-out_infinite]',
          glow: '0 0 35px 8px rgba(124,58,237,0.45), 0 0 70px 18px rgba(59,130,246,0.28)',
        };
      case 'error':
        return {
          outer: 'animate-[orbShake_0.5s_ease-in-out_infinite]',
          ring: 'opacity-30',
          glow: '0 0 30px 8px rgba(239,68,68,0.5), 0 0 60px 15px rgba(239,68,68,0.25)',
        };
      default: // idle
        return {
          outer: 'animate-[orbBreathe_3s_ease-in-out_infinite]',
          ring: 'opacity-20',
          glow: '0 0 25px 6px rgba(124,58,237,0.3), 0 0 50px 12px rgba(59,130,246,0.15)',
        };
    }
  }, [state]);

  const bgGradient =
    state === 'error'
      ? 'bg-gradient-to-br from-red-500 to-red-700'
      : 'bg-gradient-to-br from-purple-600 to-blue-500';

  return (
    <>
      {/* Keyframes injected once via <style> — safe since React deduplicates identical <style> tags */}
      <style>{`
        @keyframes orbBreathe {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.06); }
        }
        @keyframes orbPulsefast {
          0%, 100% { transform: scale(1); }
          50% { transform: scale(1.12); }
        }
        @keyframes orbSpin {
          0% { transform: rotate(0deg) scale(1); }
          50% { transform: rotate(180deg) scale(1.05); }
          100% { transform: rotate(360deg) scale(1); }
        }
        @keyframes orbSpeak {
          0%, 100% { transform: scale(1); }
          25% { transform: scale(1.08); }
          75% { transform: scale(0.95); }
        }
        @keyframes orbShake {
          0%, 100% { transform: translateX(0); }
          20% { transform: translateX(-4px); }
          40% { transform: translateX(4px); }
          60% { transform: translateX(-3px); }
          80% { transform: translateX(3px); }
        }
        @keyframes orbRing {
          0% { transform: scale(1); opacity: 0.5; }
          100% { transform: scale(1.6); opacity: 0; }
        }
      `}</style>

      <div
        className="relative flex items-center justify-center"
        style={{ width: px, height: px }}
      >
        {/* Outer ring pulse */}
        <div
          className={`absolute inset-0 rounded-full ${bgGradient} ${animationStyle.ring}`}
        />

        {/* Second decorative ring */}
        <div
          className={`absolute rounded-full ${bgGradient} opacity-10`}
          style={{ width: px * 0.85, height: px * 0.85 }}
        />

        {/* Main orb */}
        <div
          className={`relative rounded-full ${bgGradient} ${animationStyle.outer} flex items-center justify-center`}
          style={{
            width: px * 0.7,
            height: px * 0.7,
            boxShadow: animationStyle.glow,
          }}
        >
          {/* Inner highlight */}
          <div
            className="rounded-full bg-white/20"
            style={{ width: px * 0.3, height: px * 0.3 }}
          />
        </div>
      </div>
    </>
  );
}
