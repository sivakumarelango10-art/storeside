"use client";

import * as React from "react";
import { Activity, Search } from "lucide-react";
import { useAdmin } from "@/components/providers/admin-provider";
import { formatAdminTimestamp } from "@/lib/admin";
import type { AdminActivityEventType } from "@/types/admin";

const EVENT_TYPE_OPTIONS: AdminActivityEventType[] = [
  "Seller Added",
  "Product Created",
  "Product Updated",
  "Order Placed",
  "Demo Moderation Action",
  "Store Settings Updated",
  "Category Updated",
  "Platform Settings Updated",
];

export function AdminActivityClient() {
  const { activityLogs } = useAdmin();

  const [searchQuery, setSearchQuery] = React.useState("");
  const [eventFilter, setEventFilter] = React.useState<
    "all" | AdminActivityEventType
  >("all");

  const filteredLogs = React.useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return activityLogs.filter((event) => {
      if (eventFilter !== "all" && event.eventType !== eventFilter) {
        return false;
      }
      if (query.length > 0) {
        const matchesDesc = event.description.toLowerCase().includes(query);
        const matchesEntity = event.entityLabel.toLowerCase().includes(query);
        if (!matchesDesc && !matchesEntity) {
          return false;
        }
      }
      return true;
    });
  }, [activityLogs, eventFilter, searchQuery]);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border border-zinc-200 bg-white p-6 shadow-xs">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
            Audit Trail
          </p>
          <h1 className="mt-1 font-display text-2xl font-semibold text-zinc-950">
            Platform Activity Logs ({activityLogs.length})
          </h1>
          <p className="mt-1 text-sm text-zinc-600">
            Chronological log of demo marketplace events and local admin
            actions formatted deterministically in UTC.
          </p>
        </div>

        <span className="rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-xs font-medium text-zinc-700">
          Demo Event Log
        </span>
      </div>

      {/* Filters */}
      <div className="rounded-3xl border border-zinc-200 bg-white p-4 shadow-xs sm:p-5">
        <div className="grid grid-cols-1 gap-3 md:grid-cols-12">
          <div className="relative md:col-span-7">
            <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search activity description or entity..."
              aria-label="Search activity logs"
              className="h-11 w-full rounded-xl border border-zinc-200 bg-zinc-50 pl-10 pr-4 text-sm text-zinc-900 focus:border-zinc-950 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="md:col-span-5">
            <label htmlFor="admin-activity-type-filter" className="sr-only">
              Filter by event type
            </label>
            <select
              id="admin-activity-type-filter"
              value={eventFilter}
              onChange={(e) =>
                setEventFilter(
                  e.target.value as "all" | AdminActivityEventType,
                )
              }
              className="h-11 w-full rounded-xl border border-zinc-200 bg-white px-3.5 text-sm text-zinc-900 focus:border-zinc-950 focus:outline-none"
            >
              <option value="all">All event types</option>
              {EVENT_TYPE_OPTIONS.map((type) => (
                <option key={type} value={type}>
                  {type}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {filteredLogs.length === 0 ? (
        <div className="rounded-3xl border border-dashed border-zinc-300 bg-white p-10 text-center">
          <Activity className="mx-auto h-10 w-10 text-zinc-400" />
          <p className="mt-3 font-display text-lg font-semibold text-zinc-950">
            No matching activity events
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-3xl border border-zinc-200 bg-white shadow-xs">
          <div className="divide-y divide-zinc-100">
            {filteredLogs.map((event) => (
              <div
                key={event.id}
                className="flex flex-wrap items-start justify-between gap-3 px-6 py-4 hover:bg-zinc-50/70"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-zinc-950 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-white">
                      {event.eventType}
                    </span>
                    <span className="rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-0.5 text-[11px] font-medium text-zinc-700">
                      {event.entityType}: {event.entityLabel}
                    </span>
                  </div>
                  <p className="text-sm text-zinc-800">{event.description}</p>
                </div>

                <span className="shrink-0 font-mono text-xs text-zinc-500">
                  {formatAdminTimestamp(event.timestamp)} UTC
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
