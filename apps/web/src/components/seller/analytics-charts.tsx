"use client";

import * as React from "react";
import { Badge } from "@/components/ui/badge";
import { formatCurrencyFromCents } from "@/lib/format";
import type { SampleAnalyticsPoint } from "@/types/seller";

interface AnalyticsChartsProps {
  series: SampleAnalyticsPoint[];
}

export function AnalyticsCharts({ series }: AnalyticsChartsProps) {
  const [selectedIndex, setSelectedIndex] = React.useState<number>(
    Math.max(0, series.length - 1),
  );

  const maxRevenue = React.useMemo(
    () => Math.max(10000, ...series.map((point) => point.revenueCents)),
    [series],
  );

  const maxOrders = React.useMemo(
    () => Math.max(10, ...series.map((point) => point.ordersCount)),
    [series],
  );

  const selectedPoint = series[selectedIndex] ?? series[series.length - 1];

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
      {/* Revenue Overview Chart */}
      <section className="rounded-3xl border border-linen bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-semibold text-ink">
                Revenue Overview
              </h2>
              <Badge variant="neutral">Sample Analytics</Badge>
            </div>
            <p className="mt-1 text-xs text-ink-muted">
              6-month studio revenue trend (sample baseline + local demo orders)
            </p>
          </div>
          {selectedPoint && (
            <div className="rounded-2xl bg-surface px-3 py-1.5 text-right">
              <p className="text-[11px] font-medium text-ink-muted">
                {selectedPoint.label}
              </p>
              <p className="font-mono text-sm font-semibold text-pine">
                {formatCurrencyFromCents(selectedPoint.revenueCents)}
              </p>
            </div>
          )}
        </div>

        <div className="mt-6">
          <div className="flex h-48 items-end justify-between gap-2 sm:gap-4">
            {series.map((point, index) => {
              const heightPercent = Math.max(
                12,
                Math.round((point.revenueCents / maxRevenue) * 100),
              );
              const isSelected = index === selectedIndex;

              return (
                <button
                  key={point.label}
                  type="button"
                  onClick={() => setSelectedIndex(index)}
                  className="group flex h-full flex-1 flex-col items-center justify-end gap-2 focus:outline-none"
                  aria-label={`${point.label}: ${formatCurrencyFromCents(point.revenueCents)}`}
                >
                  <span className="hidden font-mono text-[11px] text-ink-muted transition-colors group-hover:text-ink sm:inline">
                    $
                    {new Intl.NumberFormat("en-US").format(
                      Math.round(point.revenueCents / 100),
                    )}
                  </span>
                  <div className="flex h-36 w-full items-end rounded-2xl bg-surface p-1">
                    <div
                      className={`w-full rounded-xl transition-all ${
                        isSelected
                          ? "bg-pine"
                          : "bg-pine/35 group-hover:bg-pine/65"
                      }`}
                      style={{ height: `${heightPercent}%` }}
                    />
                  </div>
                  <span
                    className={`text-xs font-medium ${
                      isSelected ? "text-ink" : "text-ink-muted"
                    }`}
                  >
                    {point.label}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      </section>

      {/* Orders Overview Chart */}
      <section className="rounded-3xl border border-linen bg-white p-5 shadow-xs sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-lg font-semibold text-ink">
                Orders Overview
              </h2>
              <Badge variant="neutral">Sample Analytics</Badge>
            </div>
            <p className="mt-1 text-xs text-ink-muted">
              Monthly order volume across demo storefront activity
            </p>
          </div>
          {selectedPoint && (
            <div className="rounded-2xl bg-surface px-3 py-1.5 text-right">
              <p className="text-[11px] font-medium text-ink-muted">
                {selectedPoint.label}
              </p>
              <p className="font-mono text-sm font-semibold text-ink">
                {selectedPoint.ordersCount} orders
              </p>
            </div>
          )}
        </div>

        <div className="mt-6">
          <svg
            viewBox="0 0 360 150"
            className="h-48 w-full overflow-visible"
            role="img"
            aria-label="Sample 6-month orders trend chart"
          >
            {/* Horizontal grid lines */}
            {[25, 65, 105].map((y) => (
              <line
                key={y}
                x1="12"
                y1={y}
                x2="348"
                y2={y}
                stroke="#e5dfd3"
                strokeDasharray="4 4"
                strokeWidth="1"
              />
            ))}

            {/* Trend polyline */}
            <polyline
              fill="none"
              stroke="#24543b"
              strokeWidth="3"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={series
                .map((point, index) => {
                  const x = 30 + index * 60;
                  const y =
                    118 - Math.round((point.ordersCount / maxOrders) * 86);
                  return `${x},${y}`;
                })
                .join(" ")}
            />

            {/* Data points & labels */}
            {series.map((point, index) => {
              const x = 30 + index * 60;
              const y = 118 - Math.round((point.ordersCount / maxOrders) * 86);
              const isSelected = index === selectedIndex;

              return (
                <g
                  key={point.label}
                  className="cursor-pointer"
                  onClick={() => setSelectedIndex(index)}
                >
                  <circle
                    cx={x}
                    cy={y}
                    r={isSelected ? 7 : 5}
                    fill={isSelected ? "#24543b" : "#ffffff"}
                    stroke="#24543b"
                    strokeWidth="2.5"
                  />
                  <text
                    x={x}
                    y={y - 12}
                    textAnchor="middle"
                    className="fill-ink text-[10px] font-medium"
                  >
                    {point.ordersCount}
                  </text>
                  <text
                    x={x}
                    y="142"
                    textAnchor="middle"
                    className="fill-ink-muted text-[11px]"
                  >
                    {point.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>
    </div>
  );
}
