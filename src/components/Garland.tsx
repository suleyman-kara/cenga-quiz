import type { CSSProperties } from "react";
import { useReducedMotion } from "../theme/motion";

const COUNT = { stage: 24, phone: 10 } as const;

/**
 * A string of fairy lights along the top edge for the New Year theme. Pure decoration
 * (aria-hidden, no pointer events, behind the content), opacity-only twinkle; under reduced
 * motion the bulbs stay lit and still.
 */
export function Garland({ variant }: { variant: "stage" | "phone" }) {
  const reduced = useReducedMotion();
  const n = COUNT[variant];
  // one sagging arc of wire per bulb; bulbs hang at the low point of each arc
  const wire = Array.from({ length: n }, (_, i) => `Q${i * 100 + 50} 34 ${(i + 1) * 100} 4`).join(" ");
  return (
    <div
      className={["garland", `garland--${variant}`, reduced && "garland--still"].filter(Boolean).join(" ")}
      aria-hidden="true"
    >
      <svg className="garland__wire" viewBox={`0 0 ${n * 100} 40`} preserveAspectRatio="none" focusable="false">
        <path d={`M0 4 ${wire}`} />
      </svg>
      {Array.from({ length: n }, (_, i) => (
        <span
          key={i}
          className="garland__bulb"
          data-color={i % 4}
          style={{ "--x": `${(((i + 0.5) / n) * 100).toFixed(3)}%`, "--i": i } as CSSProperties}
        />
      ))}
    </div>
  );
}
