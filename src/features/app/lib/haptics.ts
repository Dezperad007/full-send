/**
 * Haptic feedback: Farcaster mini app haptics when available, else navigator.vibrate.
 * Fire-and-forget; never throws. Silent under prefers-reduced-motion.
 */
type Kind = "select" | "light" | "medium" | "heavy" | "success" | "error";

const VIBE: Record<Kind, number | number[]> = { select: 6, light: 10, medium: 18, heavy: 30, success: [12, 60, 18], error: [30, 50, 30] };

export function haptic(kind: Kind = "light") {
  if (typeof window === "undefined") return;
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
  void (async () => {
    try {
      const { sdk } = await import("@farcaster/miniapp-sdk");
      if (await sdk.isInMiniApp()) {
        if (kind === "select") await sdk.haptics.selectionChanged();
        else if (kind === "success" || kind === "error") await sdk.haptics.notificationOccurred(kind);
        else await sdk.haptics.impactOccurred(kind);
        return;
      }
    } catch { /* fall through */ }
    try { navigator.vibrate?.(VIBE[kind]); } catch { /* unsupported */ }
  })();
}
