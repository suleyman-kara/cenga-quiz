import type { CSSProperties } from "react";
import { useReducedMotion } from "../theme/motion";

const COUNT = { stage: 36, phone: 14 } as const;

/** Deterministic pseudo-random in [0, 1) so renders (and tests) are stable. */
const rand = (i: number, salt: number) => {
  const x = Math.sin(i * 12.9898 + salt * 78.233) * 43758.5453;
  return x - Math.floor(x);
};

/**
 * Falling snow for the New Year theme. Pure decoration (aria-hidden, no pointer events),
 * transform/opacity-only CSS animation; under reduced motion the flakes stay still.
 * The phone variant has fewer flakes to stay light on older devices.
 */
export function Snowfall({ variant }: { variant: "stage" | "phone" }) {
  const reduced = useReducedMotion();
  const n = COUNT[variant];
  return (
    <div
      className={["snowfall", `snowfall--${variant}`, reduced && "snowfall--still"].filter(Boolean).join(" ")}
      aria-hidden="true"
    >
      {Array.from({ length: n }, (_, i) => {
        const size = (variant === "stage" ? 12 : 10) + Math.round(rand(i, 1) * (variant === "stage" ? 14 : 8));
        const spin = Math.round((rand(i, 8) - 0.5) * 360);
        return (
          <span
            key={i}
            className="snowfall__flake"
            style={
              {
                "--x": `${(rand(i, 2) * 100).toFixed(2)}%`,
                "--y": `${(rand(i, 6) * 100).toFixed(2)}%`,
                "--size": `${size}px`,
                "--dur": `${(9 + rand(i, 3) * 10).toFixed(1)}s`,
                "--delay": `${(-rand(i, 4) * 19).toFixed(1)}s`,
                "--drift": `${Math.round((rand(i, 5) - 0.5) * 80)}px`,
                "--o": (0.45 + rand(i, 7) * 0.5).toFixed(2),
                "--spin": `${spin}deg`,
              } as CSSProperties
            }
          />
        );
      })}
    </div>
  );
}
