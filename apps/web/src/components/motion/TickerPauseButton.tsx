"use client";

import { Pause, Play } from "iconsax-react";
import { useState } from "react";

// Visible pause control for the destination ticker (moving content must be pausable, not only on hover/focus).
// It sets data-paused on the closest ticker section; styles/motion.css stops the animation from that attribute.
export function TickerPauseButton() {
  const [paused, setPaused] = useState(false);
  return (
    <button
      type="button"
      className="mo-dest-pause"
      aria-pressed={paused}
      aria-label={paused ? "Play destinations" : "Pause destinations"}
      onClick={(event) => {
        const next = !paused;
        setPaused(next);
        const section = event.currentTarget.closest(".mo-dest");
        if (section) section.toggleAttribute("data-paused", next);
      }}
    >
      {paused ? <Play size={16} color="currentColor" variant="Bold" /> : <Pause size={16} color="currentColor" variant="Bold" />}
    </button>
  );
}
