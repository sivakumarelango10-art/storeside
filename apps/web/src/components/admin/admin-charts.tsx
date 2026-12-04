"use client";

import * as React from "react";
import { formatAdminNumber } from "@/lib/admin";
import { formatCurrencyFromCents } from "@/lib/format";
import type { PlatformTrendPoint } from "@/types/admin";

export function AdminPlatformCharts({
  series,
}: {
  series: PlatformTrendPoint[];
}) {
  const [selectedIndex, setSelectedIndex] = React.useState(
    Math.max(0, series.length - 1),
  );

  const maxRevenue = React.useMemo(
    () => Math.max(10000, ...series.map((p) => p.revenueCents)),
    [series],
  );
  const maxOrders = React.useMemo(
    () => Math.max(10, ...series.map((p) => p.ordersCount)),
    [series],
  );
  const maxSellers = React.useMemo(
    () => Math.max(1, ...series.map((p) => p.sellersCount)),
    [series],
  );

  const activePoint = series[selectedIndex] ?? series[series.length - 1];

  return (
    <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
      {/* Revenue Trend Chart */}
      <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-xs">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-semibold text-zinc-950">
                Revenue Trend
              </h2>
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600">
                Sample Analytics
              </span>
            </div>
            <p className="mt-0.5 text-xs text-zinc-500">
              Gross demo order value baseline
            </p>
          </div>
          {activePoint && (
            <span className="font-mono text-xs font-semibold text-zinc-950">
              {formatCurrencyFromCents(activePoint.revenueCents)}
            </span>
          )}
        </div>

        <div className="mt-5 flex h-40 items-end justify-between gap-2">
          {series.map((point, index) => {
            const pct = Math.max(
              14,
              Math.round((point.revenueCents / maxRevenue) * 100),
            );
            const selected = index === selectedIndex;
            return (
              <button
                key={point.label}
                type="button"
                onClick={() => setSelectedIndex(index)}
                className="flex h-full flex-1 flex-col items-center justify-end gap-1.5 focus:outline-none"
                aria-label={`${point.label} revenue ${formatCurrencyFromCents(point.revenueCents)}`}
              >
                <div className="flex h-28 w-full items-end rounded-xl bg-zinc-100 p-1">
                  <div
                    className={`w-full rounded-lg transition-all ${
                      selected
                        ? "bg-zinc-950"
                        : "bg-zinc-400 hover:bg-zinc-600"
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
                <span
                  className={`text-[11px] font-medium ${
                    selected ? "text-zinc-950" : "text-zinc-500"
                  }`}
                >
                  {point.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      {/* Order Trend Chart */}
      <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-xs">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-semibold text-zinc-950">
                Order Trend
              </h2>
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600">
                Sample Analytics
              </span>
            </div>
            <p className="mt-0.5 text-xs text-zinc-500">
              Cross-seller demo order volume
            </p>
          </div>
          {activePoint && (
            <span className="font-mono text-xs font-semibold text-zinc-950">
              {formatAdminNumber(activePoint.ordersCount)} orders
            </span>
          )}
        </div>

        <div className="mt-5">
          <svg
            viewBox="0 0 360 136"
            className="h-40 w-full overflow-visible"
            role="img"
            aria-label="Sample platform order trend chart"
          >
            {[24, 58, 92].map((y) => (
              <line
                key={y}
                x1="12"
                y1={y}
                x2="348"
                y2={y}
                stroke="#e4e4e7"
                strokeDasharray="4 4"
                strokeWidth="1"
              />
            ))}
            <polyline
              fill="none"
              stroke="#09090b"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              points={series
                .map((point, index) => {
                  const x = 30 + index * 60;
                  const y =
                    104 - Math.round((point.ordersCount / maxOrders) * 72);
                  return `${x},${y}`;
                })
                .join(" ")}
            />
            {series.map((point, index) => {
              const x = 30 + index * 60;
              const y = 104 - Math.round((point.ordersCount / maxOrders) * 72);
              const selected = index === selectedIndex;
              return (
                <g
                  key={point.label}
                  className="cursor-pointer"
                  onClick={() => setSelectedIndex(index)}
                >
                  <circle
                    cx={x}
                    cy={y}
                    r={selected ? 6 : 4}
                    fill={selected ? "#09090b" : "#ffffff"}
                    stroke="#09090b"
                    strokeWidth="2"
                  />
                  <text
                    x={x}
                    y={y - 10}
                    textAnchor="middle"
                    className="fill-zinc-900 text-[10px] font-medium"
                  >
                    {point.ordersCount}
                  </text>
                  <text
                    x={x}
                    y="128"
                    textAnchor="middle"
                    className="fill-zinc-500 text-[11px]"
                  >
                    {point.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </section>

      {/* Seller Growth Chart */}
      <section className="rounded-3xl border border-zinc-200 bg-white p-5 shadow-xs">
        <div className="flex items-start justify-between gap-2">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="font-display text-base font-semibold text-zinc-950">
                Seller Growth
              </h2>
              <span className="rounded-full bg-zinc-100 px-2 py-0.5 text-[10px] font-medium text-zinc-600">
                Sample Analytics
              </span>
            </div>
            <p className="mt-0.5 text-xs text-zinc-500">
              Independent stores in demo directory
            </p>
          </div>
          {activePoint && (
            <span className="font-mono text-xs font-semibold text-zinc-950">
              {activePoint.sellersCount} stores
            </span>
          )}
        </div>

        <div className="mt-5 flex h-40 items-end justify-between gap-2">
          {series.map((point, index) => {
            const pct = Math.max(
              18,
              Math.round((point.sellersCount / maxSellers) * 100),
            );
            const selected = index === selectedIndex;
            return (
              <button
                key={point.label}
                type="button"
                onClick={() => setSelectedIndex(index)}
                className="flex h-full flex-1 flex-col items-center justify-end gap-1.5 focus:outline-none"
                aria-label={`${point.label} sellers ${point.sellersCount}`}
              >
                <span className="font-mono text-[10px] text-zinc-500">
                  {point.sellersCount}
                </span>
                <div className="flex h-24 w-full items-end rounded-xl bg-zinc-100 p-1">
                  <div
                    className={`w-full rounded-lg transition-all ${
                      selected
                        ? "bg-zinc-950"
                        : "bg-zinc-500 hover:bg-zinc-700"
                    }`}
                    style={{ height: `${pct}%` }}
                  />
                </div>
                <span
                  className={`text-[11px] font-medium ${
                    selected ? "text-zinc-950" : "text-zinc-500"
                  }`}
                >
                  {point.label}
                </span>
              </button>
            );
          })}
        </div>
      </section>
    </div>
  );
}
