import { useCallback, useEffect, useRef, useState } from 'react';

interface TransientMessage {
  text: string;
  tone: 'ok' | 'error' | 'neutral';
}

/** Manages an accessible transient status message with automatic unmount cleanup. */
export function useTemporaryMessage(defaultDurationMs = 3000) {
  const [message, setMessage] = useState<TransientMessage | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clear = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setMessage(null);
  }, []);

  const show = useCallback(
    (
      text: string,
      tone: TransientMessage['tone'] = 'neutral',
      durationMs: number | null = defaultDurationMs
    ) => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      setMessage({ text, tone });
      if (durationMs !== null) {
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          setMessage(null);
        }, durationMs);
      }
    },
    [defaultDurationMs]
  );

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  return { message, show, clear };
}
