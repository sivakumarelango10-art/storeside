"use client";

import * as React from "react";
import { AlertTriangle, X } from "lucide-react";
import { Button } from "@/components/ui/button";

interface AdminConfirmModalProps {
  open: boolean;
  title: string;
  description: string;
  confirmLabel: string;
  tone?: "warning" | "primary";
  showReasonField?: boolean;
  reasonLabel?: string;
  reasonPlaceholder?: string;
  isSubmitting?: boolean;
  onConfirm: (reason: string) => void | Promise<void>;
  onClose: () => void;
}

function AdminConfirmDialogContent({
  title,
  description,
  confirmLabel,
  tone = "warning",
  showReasonField = true,
  reasonLabel = "Audit reason (optional)",
  reasonPlaceholder = "Document why this action is being taken...",
  isSubmitting = false,
  onConfirm,
  onClose,
}: Omit<AdminConfirmModalProps, "open">) {
  const [reason, setReason] = React.useState("");

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-confirm-title"
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4 backdrop-blur-[2px]"
    >
      <div className="w-full max-w-md rounded-3xl border border-linen bg-white p-6 shadow-xl">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <span
              className={
                tone === "warning"
                  ? "mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-[#f6ede0] text-[#7c4d20]"
                  : "mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-surface-sage text-pine"
              }
            >
              <AlertTriangle className="h-5 w-5" aria-hidden="true" />
            </span>
            <div>
              <h2
                id="admin-confirm-title"
                className="font-display text-lg font-semibold text-ink"
              >
                {title}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                {description}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={isSubmitting}
            aria-label="Close confirmation dialog"
            className="rounded-full p-1 text-ink-muted transition-colors hover:bg-surface-muted hover:text-ink"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {showReasonField ? (
          <div className="mt-4">
            <label
              htmlFor="admin-confirm-reason"
              className="block text-xs font-semibold tracking-wide text-ink uppercase"
            >
              {reasonLabel}
            </label>
            <textarea
              id="admin-confirm-reason"
              rows={3}
              maxLength={500}
              value={reason}
              onChange={(event) => setReason(event.target.value)}
              placeholder={reasonPlaceholder}
              className="mt-1.5 w-full rounded-2xl border border-linen bg-white px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus-visible:border-pine focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-pine/20"
            />
          </div>
        ) : null}

        <div className="mt-5 flex items-center justify-end gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSubmitting}
            onClick={onClose}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant={tone === "warning" ? "secondary" : "primary"}
            size="sm"
            disabled={isSubmitting}
            onClick={() => void onConfirm(reason)}
          >
            {isSubmitting ? "Applying..." : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

export function AdminConfirmModal({ open, ...props }: AdminConfirmModalProps) {
  if (!open) {
    return null;
  }
  return <AdminConfirmDialogContent {...props} />;
}
