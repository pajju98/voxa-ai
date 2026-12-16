/**
 * Three bouncing dots — shown while the assistant is thinking.
 */
export default function ThinkingIndicator() {
  return (
    <>
      <style>{`
        @keyframes thinkBounce {
          0%, 80%, 100% { transform: translateY(0); }
          40% { transform: translateY(-10px); }
        }
      `}</style>

      <div className="flex items-center gap-1.5 px-4 py-3">
        {[0, 1, 2].map((i) => (
          <div
            key={i}
            className="w-2.5 h-2.5 rounded-full bg-gradient-to-r from-purple-500 to-blue-400"
            style={{
              animation: `thinkBounce 1.2s ease-in-out ${i * 0.16}s infinite`,
            }}
          />
        ))}
      </div>
    </>
  );
}
