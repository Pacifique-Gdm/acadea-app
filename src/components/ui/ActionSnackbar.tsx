import { useEffect } from "react";
import { Notice } from "./Notice";

export function ActionSnackbar({ message, onClose }: { message: string; onClose: () => void }) {
  useEffect(() => {
    if (!message) return undefined;
    const timer = window.setTimeout(onClose, 4000);
    return () => window.clearTimeout(timer);
  }, [message, onClose]);

  if (!message) return null;

  return (
    <Notice tone="info" role="status" aria-live="polite" className="fixed bottom-24 left-1/2 z-[90] w-[calc(100%-2rem)] max-w-lg -translate-x-1/2 shadow-xl">
      {message}
    </Notice>
  );
}
