import { type CSSProperties } from "react";
import {
  allocatePlates,
  stackGeometry,
  type StackGroup,
} from "./barbellLayout";
import { type Counts, type PlateMode } from "./calculator";
import { type Motion } from "./workoutState";

const heights = { 45: 48, 25: 39, 10: 29, 5: 21 };
const colors = { 45: "#c7f86c", 25: "#91b65b", 10: "#738b60", 5: "#546b49" };
const compactCount = new Intl.NumberFormat("en", {
  notation: "compact",
  maximumFractionDigits: 0,
});
function Stack({
  groups,
  side,
}: {
  groups: StackGroup[];
  side: "left" | "right";
}) {
  const geometry = stackGeometry(groups);
  const length = geometry.reduce((sum, group) => sum + group.width, 0);
  return (
    <g
      data-side={side}
      transform={
        side === "left" ? "translate(140 0) scale(-1 1)" : "translate(220 0)"
      }
    >
      {geometry.map((group) => (
        <g key={group.plate} data-plate={group.plate} data-count={group.count}>
          {Array.from({ length: group.shown }, (_, index) => (
            <rect
              key={index}
              x={group.offset + index * group.pitch}
              y={36 - heights[group.plate] / 2}
              width={group.pitch - 1.5}
              height={heights[group.plate]}
              rx="2"
              fill={colors[group.plate]}
              stroke="#172414"
              strokeWidth="1"
            />
          ))}
          {group.count > 3 && (
            <text
              x={group.offset + group.width / 2}
              y="8"
              textAnchor="middle"
              transform={
                side === "left"
                  ? `translate(${2 * (group.offset + group.width / 2)} 0) scale(-1 1)`
                  : undefined
              }
              className="stack-label"
            >
              ×{compactCount.format(group.count)}
            </text>
          )}
        </g>
      ))}
      <rect
        data-collar="true"
        x={length + 2}
        y="25"
        width="5"
        height="22"
        rx="1.5"
        fill="#d0d8d2"
        stroke="#5e6f64"
      />
    </g>
  );
}
export default function Barbell({
  counts,
  mode,
  barEnabled,
  motion,
}: {
  counts: Counts;
  mode: PlateMode;
  barEnabled: boolean;
  motion: Motion | null;
}) {
  const allocation = allocatePlates(counts, mode);
  const describe = (groups: StackGroup[]) =>
    groups.length
      ? groups.map((group) => `${group.count} × ${group.plate} lb`).join(", ")
      : "empty";
  const strength = Math.min(1, (motion?.weight ?? 0) / 90);
  const style = {
    "--drop": `${3 + strength * 7}px`,
    "--lift": `${-(3 + strength * 4 + (motion?.kind === "clear" ? 3 : 0))}px`,
    "--shake": `${0.5 + strength * 2}px`,
    "--shake-negative": `${-(0.5 + strength * 2)}px`,
    "--impact-duration": `${200 + strength * 120}ms`,
  } as CSSProperties;
  return (
    <div
      className="barbell-display"
      role="img"
      aria-label={`Barbell illustration. Bar weight ${barEnabled ? "included" : "excluded"}. Left: ${describe(allocation.left)}. Right: ${describe(allocation.right)}.`}
    >
      <div
        key={motion?.id ?? 0}
        className="impact-shake"
        data-motion={motion?.kind ?? "none"}
        data-motion-id={motion?.id ?? 0}
        data-weight={motion?.weight ?? 0}
        style={style}
      >
        <div className="barbell-motion">
          <svg
            viewBox="0 0 360 72"
            aria-hidden="true"
            className={`barbell-svg ${barEnabled ? "" : "bar-inactive"}`}
          >
            <defs>
              <linearGradient id="bar-metal" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0" stopColor="#e1e7e2" />
                <stop offset="0.45" stopColor="#8b9c91" />
                <stop offset="1" stopColor="#47564c" />
              </linearGradient>
            </defs>
            <g className="bar-hardware">
              <rect
                x="12"
                y="32"
                width="336"
                height="8"
                rx="3"
                fill="url(#bar-metal)"
              />
              <rect
                x="142"
                y="28"
                width="5"
                height="16"
                rx="1"
                fill="#b8c4bc"
              />
              <rect
                x="213"
                y="28"
                width="5"
                height="16"
                rx="1"
                fill="#b8c4bc"
              />
              <path
                d="M156 34h48M156 38h48"
                stroke="#45564a"
                strokeDasharray="2 2"
              />
            </g>
            <Stack groups={allocation.left} side="left" />
            <Stack groups={allocation.right} side="right" />
          </svg>
        </div>
      </div>
    </div>
  );
}
