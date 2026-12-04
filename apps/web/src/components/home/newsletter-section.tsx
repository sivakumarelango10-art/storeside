"use client";

import * as React from "react";
import { CheckCircle2, Loader2, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type NewsletterStatus = "idle" | "submitting" | "success" | "error";

/** Interactive newsletter signup preview with accessible validation, loading, and confirmation states. */
export function NewsletterSection() {
  const [email, setEmail] = React.useState("");
  const [roleInterest, setRoleInterest] = React.useState<"shopper" | "seller">(
    "shopper"
  );
  const [status, setStatus] = React.useState<NewsletterStatus>("idle");
  const [errorText, setErrorText] = React.useState<string | null>(null);

  const timerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  React.useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  const handleSubmit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const trimmed = email.trim();
    const isEmailValid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);

    if (!isEmailValid) {
      setStatus("error");
      setErrorText("Please enter a valid email address (for example, name@example.com).");
      return;
    }

    setErrorText(null);
    setStatus("submitting");

    if (timerRef.current) {
      clearTimeout(timerRef.current);
    }

    timerRef.current = setTimeout(() => {
      setStatus("success");
    }, 350);
  };

  return (
    <section
      id="newsletter"
      aria-labelledby="newsletter-heading"
      className="bg-surface/75 py-16 sm:py-20"
    >
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="relative overflow-hidden rounded-3xl border border-[#cfe0d4] bg-[#eef4ef] p-7 sm:p-10 lg:p-14">
          <div className="grid items-center gap-8 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-semibold text-pine">
                <Mail className="h-3.5 w-3.5" aria-hidden="true" />
                Seasonal Studio Dispatch
              </span>
              <h2
                id="newsletter-heading"
                className="mt-4 font-display text-3xl font-semibold tracking-tight text-ink sm:text-4xl"
              >
                New maker drops & quiet eco living notes, twice a month.
              </h2>
              <p className="mt-3 max-w-xl text-base leading-relaxed text-ink-secondary">
                Receive curated seasonal editions, small-batch restock alerts,
                and StoreSide merchant launch invitations. Zero spam—ever.
              </p>
            </div>

            <div className="lg:col-span-6">
              {status === "success" ? (
                <div
                  role="status"
                  className="rounded-2xl border border-[#b9d6c1] bg-white p-6 shadow-xs"
                >
                  <div className="flex items-start gap-3">
                    <CheckCircle2
                      className="mt-0.5 h-6 w-6 shrink-0 text-pine"
                      aria-hidden="true"
                    />
                    <div>
                      <h3 className="font-display text-xl font-semibold text-ink">
                        Preview confirmation saved
                      </h3>
                      <p className="mt-1 text-sm text-ink-secondary">
                        You previewed signing up{" "}
                        <span className="font-semibold text-ink">{email}</span>{" "}
                        for{" "}
                        {roleInterest === "seller"
                          ? "StoreSide maker updates"
                          : "curated shopper dispatches"}
                        . No network request was sent in this static Phase 1
                        prototype.
                      </p>
                      <Button
                        variant="secondary"
                        size="sm"
                        className="mt-4"
                        onClick={() => {
                          setEmail("");
                          setStatus("idle");
                        }}
                      >
                        Try Another Email
                      </Button>
                    </div>
                  </div>
                </div>
              ) : (
                <form
                  onSubmit={handleSubmit}
                  noValidate
                  className="rounded-2xl border border-linen bg-white p-5 shadow-xs sm:p-6"
                >
                  <fieldset className="mb-4">
                    <legend className="text-xs font-semibold tracking-wider text-ink-muted uppercase">
                      Tell us what brings you to StoreSide
                    </legend>
                    <div className="mt-2.5 grid grid-cols-2 gap-2.5">
                      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-linen bg-surface/60 px-3.5 py-2.5 text-xs font-semibold text-ink has-[:checked]:border-pine has-[:checked]:bg-surface-sage has-[:checked]:text-pine">
                        <input
                          type="radio"
                          name="newsletter-role"
                          value="shopper"
                          checked={roleInterest === "shopper"}
                          onChange={() => setRoleInterest("shopper")}
                          className="accent-pine"
                        />
                        Shopper edits
                      </label>
                      <label className="flex cursor-pointer items-center gap-2 rounded-xl border border-linen bg-surface/60 px-3.5 py-2.5 text-xs font-semibold text-ink has-[:checked]:border-pine has-[:checked]:bg-surface-sage has-[:checked]:text-pine">
                        <input
                          type="radio"
                          name="newsletter-role"
                          value="seller"
                          checked={roleInterest === "seller"}
                          onChange={() => setRoleInterest("seller")}
                          className="accent-pine"
                        />
                        Opening a store
                      </label>
                    </div>
                  </fieldset>

                  <div className="flex flex-col gap-3 sm:flex-row">
                    <div className="flex-1">
                      <label htmlFor="newsletter-email" className="sr-only">
                        Email address
                      </label>
                      <Input
                        id="newsletter-email"
                        type="email"
                        autoComplete="email"
                        value={email}
                        onChange={(event) => {
                          setEmail(event.target.value);
                          if (status === "error") {
                            setStatus("idle");
                            setErrorText(null);
                          }
                        }}
                        aria-invalid={status === "error"}
                        aria-describedby={
                          status === "error"
                            ? "newsletter-error-msg"
                            : "newsletter-helper-msg"
                        }
                        placeholder="you@domain.com"
                        className="rounded-full"
                      />
                    </div>
                    <Button
                      type="submit"
                      disabled={status === "submitting"}
                      className="sm:shrink-0"
                    >
                      {status === "submitting" ? (
                        <>
                          <Loader2
                            className="h-4 w-4 animate-spin"
                            aria-hidden="true"
                          />
                          Saving...
                        </>
                      ) : (
                        "Join Dispatch"
                      )}
                    </Button>
                  </div>

                  {status === "error" && errorText ? (
                    <p
                      id="newsletter-error-msg"
                      role="alert"
                      className="mt-2.5 text-xs font-medium text-[#9a3b29]"
                    >
                      {errorText}
                    </p>
                  ) : (
                    <p
                      id="newsletter-helper-msg"
                      className="mt-2.5 text-xs text-ink-muted"
                    >
                      Prototype UI preview · Backend newsletter subscription
                      will connect in a later phase.
                    </p>
                  )}
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
