import { useEffect, useState } from "react";

/** Follow the playable viewport, including rotation inside a native WebView. */
export function usePortraitControls(onRotate: () => void) {
  const [portrait, setPortrait] = useState(() =>
    typeof window !== "undefined" && window.matchMedia("(orientation: portrait)").matches);
  useEffect(() => {
    const media = window.matchMedia("(orientation: portrait)");
    const change = () => {
      // Release both sticks and pedals before changing their meaning/layout.
      onRotate();
      setPortrait(media.matches);
    };
    media.addEventListener("change", change);
    if (media.matches !== portrait) change();
    return () => media.removeEventListener("change", change);
  }, [onRotate, portrait]);
  return portrait;
}
