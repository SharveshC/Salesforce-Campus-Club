"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Calendar, Clock, MapPin, Tag } from "lucide-react";

import SiteHeader from "@/components/header/SiteHeader";
import Footer from "@/components/footer/Footer";

type EventItem = {
  number: string;
  status: "UPCOMING" | "PAST";
  title: string;
  description: string;
  category?: string;
  date?: string;
  venue?: string;
  href?: string;
  ctaLabel?: string;
  image?: string;
  imageAlt?: string;
};

const events: EventItem[] = [
  // Add href to switch the button to a live magnetic link.
  {
    number: "01",
    status: "UPCOMING",
    category: "GAME NIGHT",
    title: "Krillion",
    description:
      "A live club game night with rounds where players join from their phones via QR code.",
    date: "First week of January 2027",
  },
];

const filters = ["ALL", "UPCOMING", "PAST"] as const;
type Filter = (typeof filters)[number];

const filterLabels: Record<Filter, string> = {
  ALL: "All",
  UPCOMING: "Upcoming",
  PAST: "Past",
};

function formatCategory(category: string) {
  return category.charAt(0).toUpperCase() + category.slice(1).toLowerCase();
}

function prefersReducedMotion() {
  if (typeof window === "undefined") {
    return true;
  }

  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function canUsePointerMotion() {
  if (typeof window === "undefined") {
    return false;
  }

  return (
    window.matchMedia("(hover: hover) and (pointer: fine)").matches &&
    !prefersReducedMotion()
  );
}

function hasControlChar(value: string) {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function isSafeInternalHref(href: string) {
  if (
    href.length === 0 ||
    href !== href.trim() ||
    hasControlChar(href) ||
    !href.startsWith("/") ||
    href.startsWith("//") ||
    href.includes("\\")
  ) {
    return false;
  }

  try {
    const parsed = new URL(href, "https://example.invalid");
    if (parsed.origin !== "https://example.invalid") {
      return false;
    }

    const decodedPath = decodeURIComponent(parsed.pathname).toLowerCase();
    if (
      decodedPath === "/events/krillion/host" ||
      decodedPath.startsWith("/events/krillion/host/")
    ) {
      return false;
    }

    return true;
  } catch {
    return false;
  }
}

function isSafeExternalHref(href: string) {
  if (href.length === 0 || href !== href.trim() || hasControlChar(href)) {
    return false;
  }

  try {
    return new URL(href).protocol === "https:";
  } catch {
    return false;
  }
}

const magneticOffsets = new WeakMap<HTMLElement, { x: number; y: number }>();

function handleMagneticPointerMove(event: React.PointerEvent<HTMLElement>) {
  if (!canUsePointerMotion()) {
    return;
  }

  const el = event.currentTarget;
  const offset = magneticOffsets.get(el) ?? { x: 0, y: 0 };
  const rect = el.getBoundingClientRect();
  const centerX = rect.left - offset.x + rect.width / 2;
  const centerY = rect.top - offset.y + rect.height / 2;
  const offsetX = Math.max(-6, Math.min(6, (event.clientX - centerX) * 0.18));
  const offsetY = Math.max(-4, Math.min(4, (event.clientY - centerY) * 0.18));

  magneticOffsets.set(el, { x: offsetX, y: offsetY });
  el.style.transition = "transform 100ms ease-out";
  el.style.transform = `translate3d(${offsetX.toFixed(2)}px, ${offsetY.toFixed(2)}px, 0)`;
}

function handleMagneticPointerReset(event: React.SyntheticEvent<HTMLElement>) {
  const el = event.currentTarget;
  magneticOffsets.set(el, { x: 0, y: 0 });
  el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
  el.style.transform = "";
}

function renderEventLink(event: EventItem) {
  if (!event.href) {
    return null;
  }

  const label = event.ctaLabel ?? "Register";
  const linkClassName =
    "group inline-flex w-fit items-center gap-2 rounded-lg bg-[#00A1E0] px-5 py-2.5 text-sm font-semibold leading-none text-[#050B18] transition-colors duration-150 hover:bg-[#69D7FF] active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#69D7FF]/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#071326]";

  if (isSafeInternalHref(event.href)) {
    return (
      <Link
        href={event.href}
        aria-label={`${label} for ${event.title}`}
        onPointerMove={handleMagneticPointerMove}
        onPointerLeave={handleMagneticPointerReset}
        onPointerCancel={handleMagneticPointerReset}
        onBlur={handleMagneticPointerReset}
        className={linkClassName}
      >
        <span>{label}</span>
        <ArrowRight
          className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1 motion-reduce:transition-none"
          aria-hidden="true"
        />
      </Link>
    );
  }

  if (isSafeExternalHref(event.href)) {
    return (
      <a
        href={event.href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`${label} for ${event.title}`}
        onPointerMove={handleMagneticPointerMove}
        onPointerLeave={handleMagneticPointerReset}
        onPointerCancel={handleMagneticPointerReset}
        onBlur={handleMagneticPointerReset}
        className={linkClassName}
      >
        <span>{label}</span>
        <ArrowRight
          className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1 motion-reduce:transition-none"
          aria-hidden="true"
        />
      </a>
    );
  }

  return null;
}

export default function EventsPage() {
  const [activeFilter, setActiveFilter] = useState<Filter>("ALL");
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const activeIndex = Math.max(0, filters.indexOf(activeFilter));
  const pillInnerRef = useRef<HTMLSpanElement | null>(null);
  const dividerRef = useRef<HTMLSpanElement | null>(null);
  const resultsRef = useRef<HTMLDivElement | null>(null);
  const hasMountedRef = useRef(false);
  const squashTimerRef = useRef<number | null>(null);
  const activeAnimationsRef = useRef<Animation[]>([]);
  const tiltStateRef = useRef<{
    lastX: number;
    lastY: number;
    lastTime: number;
    timerId: number | null;
    activeEl: HTMLElement | null;
  }>({
    lastX: 0,
    lastY: 0,
    lastTime: 0,
    timerId: null,
    activeEl: null,
  });

  useEffect(() => {
    const el = dividerRef.current;
    if (!el || prefersReducedMotion() || typeof el.animate !== "function") {
      return;
    }

    const animation = el.animate(
      [{ transform: "scaleX(0)" }, { transform: "scaleX(1)" }],
      {
        duration: 500,
        easing: "cubic-bezier(0.22, 1, 0.36, 1)",
        fill: "backwards",
      }
    );

    return () => {
      animation.cancel();
    };
  }, []);

  useEffect(() => {
    const tiltState = tiltStateRef.current;

    return () => {
      if (tiltState.timerId !== null) {
        window.clearTimeout(tiltState.timerId);
        tiltState.timerId = null;
      }
    };
  }, []);

  useEffect(() => {
    const tiltState = tiltStateRef.current;

    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      return;
    }

    if (prefersReducedMotion()) {
      return;
    }

    const pillInner = pillInnerRef.current;
    if (pillInner) {
      pillInner.style.transform = "scaleX(1.06) scaleY(0.92)";
      squashTimerRef.current = window.setTimeout(() => {
        if (pillInnerRef.current) {
          pillInnerRef.current.style.transform = "scaleX(1) scaleY(1)";
        }
        squashTimerRef.current = null;
      }, 160);
    }

    const container = resultsRef.current;
    if (container) {
      const items = Array.from(
        container.querySelectorAll<HTMLElement>("[data-event-item]")
      );
      activeAnimationsRef.current = items.flatMap((item, index) => {
        if (typeof item.animate !== "function") {
          return [];
        }

        return [
          item.animate(
            [
              { opacity: 0, transform: "translateY(8px)" },
              { opacity: 1, transform: "translateY(0)" },
            ],
            {
              duration: 220,
              delay: Math.min(index * 45, 180),
              easing: "cubic-bezier(0.22, 1, 0.36, 1)",
              fill: "backwards",
            }
          ),
        ];
      });
    }

    return () => {
      if (squashTimerRef.current !== null) {
        window.clearTimeout(squashTimerRef.current);
        squashTimerRef.current = null;
      }

      if (tiltState.timerId !== null) {
        window.clearTimeout(tiltState.timerId);
        tiltState.timerId = null;
      }
      if (tiltState.activeEl) {
        tiltState.activeEl.style.transform = "";
        tiltState.activeEl = null;
      }
      tiltState.lastTime = 0;

      for (const animation of activeAnimationsRef.current) {
        animation.cancel();
      }
      activeAnimationsRef.current = [];
    };
  }, [activeFilter]);

  function handleTiltPointerMove(event: React.PointerEvent<HTMLElement>) {
    if (!canUsePointerMotion()) {
      return;
    }

    const el =
      event.currentTarget.querySelector<HTMLElement>("[data-poster-inner]");
    if (!el) {
      return;
    }

    const state = tiltStateRef.current;
    const now = performance.now();

    if (state.activeEl !== el) {
      if (state.activeEl) {
        state.activeEl.style.transition =
          "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
        state.activeEl.style.transform =
          "perspective(900px) rotateX(0deg) rotateY(0deg)";
      }
      state.activeEl = el;
      state.lastX = event.clientX;
      state.lastY = event.clientY;
      state.lastTime = now;
      return;
    }

    const dt = Math.max(8, now - state.lastTime);
    const vx = (event.clientX - state.lastX) / dt;
    const vy = (event.clientY - state.lastY) / dt;
    const ry = Math.max(-2, Math.min(2, vx * 2.2));
    const rx = Math.max(-2, Math.min(2, -vy * 2.2));

    el.style.transition = "transform 90ms ease-out";
    el.style.transform = `perspective(900px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;

    state.lastX = event.clientX;
    state.lastY = event.clientY;
    state.lastTime = now;

    if (state.timerId !== null) {
      window.clearTimeout(state.timerId);
    }

    state.timerId = window.setTimeout(() => {
      el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
      el.style.transform = "perspective(900px) rotateX(0deg) rotateY(0deg)";
      state.timerId = null;
    }, 120);
  }

  function handleTiltPointerReset(event: React.PointerEvent<HTMLElement>) {
    const state = tiltStateRef.current;

    if (state.timerId !== null) {
      window.clearTimeout(state.timerId);
      state.timerId = null;
    }

    const el =
      event.currentTarget.querySelector<HTMLElement>("[data-poster-inner]");
    if (!el) {
      return;
    }

    if (state.activeEl === el) {
      state.activeEl = null;
    }

    el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
    el.style.transform = "perspective(900px) rotateX(0deg) rotateY(0deg)";
  }

  const filteredEvents =
    activeFilter === "ALL"
      ? events
      : events.filter((event) => event.status === activeFilter);

  return (
    <main className="overflow-hidden bg-[#050B18] text-white">
      <SiteHeader />

      {/* =====================================================
          HERO
      ===================================================== */}
      <section className="relative overflow-hidden bg-[#050B18]">
        {/* Grid */}
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.035]"
          style={{
            backgroundImage: `
              linear-gradient(rgba(255,255,255,0.7) 1px, transparent 1px),
              linear-gradient(90deg, rgba(255,255,255,0.7) 1px, transparent 1px)
            `,
            backgroundSize: "80px 80px",
          }}
        />

        {/* Glow */}
        <div className="pointer-events-none absolute right-[-15%] top-[-20%] h-[600px] w-[600px] rounded-full bg-[#0066FF]/15 blur-[150px]" />

        <div className="relative mx-auto max-w-[1500px] px-6 pb-16 pt-32 sm:px-10 sm:pb-20 lg:px-16">
          <div className="flex items-center gap-3">
            <span className="h-px w-8 bg-[#00A1E0]" />

            <span className="text-[9px] uppercase tracking-[0.35em] text-white/40 sm:text-[10px]">
              
            </span>
          </div>

          <div className="mt-8 grid items-end gap-8 lg:grid-cols-[1fr_0.45fr]">
            <h1
              className="
                text-[15vw]
                font-black
                leading-[0.8]
                tracking-[-0.08em]
                sm:text-[12vw]
                lg:text-[9vw]
              "
            >
              WHAT&apos;S
              <br />

              <span className="bg-gradient-to-r from-white via-[#69D7FF] to-[#8B5CF6] bg-clip-text pb-2 pr-4 text-transparent">
                HAPPENING?
              </span>
            </h1>
          </div>
        </div>
      </section>

      {/* =====================================================
          EVENTS
      ===================================================== */}
      <section className="bg-[#050B18]">
        <div className="mx-auto flex w-full max-w-[1500px] flex-col px-4 py-12 sm:px-8 sm:py-14 md:min-h-[70svh] lg:px-14 lg:py-16">
          {/* Header Row */}
          <div className="relative flex flex-col gap-4 pb-6 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-3xl font-semibold tracking-[-0.025em] text-white sm:text-4xl">
              Events
            </h2>

            {/* Gliding Pill Segmented Button */}
            <div
              role="group"
              aria-label="Filter events"
              className="relative inline-grid w-full max-w-[300px] grid-cols-3 rounded-full border border-white/20 bg-[#050B18] p-[3px]"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute bottom-[3px] left-[3px] top-[3px] rounded-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:transition-none"
                style={{
                  width: "calc((100% - 6px) / 3)",
                  transform: `translateX(${activeIndex * 100}%)`,
                }}
              >
                <span
                  ref={pillInnerRef}
                  className="block h-full w-full rounded-full bg-white transition-transform duration-150 ease-out motion-reduce:transition-none"
                />
              </span>

              {filters.map((filter) => {
                const isActive = activeFilter === filter;

                return (
                  <button
                    key={filter}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setActiveFilter(filter)}
                    className={`relative z-10 rounded-full bg-transparent px-2.5 py-2 text-center text-xs leading-none whitespace-nowrap transition-colors duration-150 active:scale-[0.96] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#69D7FF]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#050B18] sm:text-[13px] lg:px-3.5 ${
                      isActive
                        ? "font-semibold text-[#050B18]"
                        : "font-medium text-white/55 hover:text-white/85"
                    }`}
                  >
                    {filterLabels[filter]}
                  </button>
                );
              })}
            </div>

            <span
              ref={dividerRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-x-0 bottom-0 h-px origin-left bg-white/15"
            />
          </div>

          {/* Card Stack / Empty State */}
          <div ref={resultsRef} className="flex flex-1 flex-col">
            {filteredEvents.length === 0 ? (
              <div className="mt-8 grid min-h-[420px] w-full flex-1 grid-cols-1 overflow-hidden rounded-2xl border border-white/10 bg-[#071326] sm:mt-10 sm:min-h-[460px] lg:min-h-[480px] lg:max-h-[580px] lg:grid-cols-2">
                {/* Empty Left Panel */}
                <div className="flex flex-col justify-center p-7 sm:p-10 lg:p-12">
                  <p
                    data-event-item
                    className="text-lg font-semibold tracking-[-0.015em] text-white/75 sm:text-xl"
                  >
                    No past events yet.
                  </p>
                </div>

                {/* Empty Right Panel */}
                <div className="relative min-h-[220px] border-t border-white/10 bg-[#061A40] lg:min-h-full lg:border-l lg:border-t-0">
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 opacity-60"
                    style={{
                      backgroundImage:
                        "linear-gradient(to right, rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.05) 1px, transparent 1px)",
                      backgroundSize: "36px 36px",
                    }}
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-6 rounded-lg border border-dashed border-white/15 sm:inset-8"
                  />
                </div>
              </div>
            ) : (
              <div className="mt-8 flex flex-1 flex-col gap-6 sm:mt-10">
                {filteredEvents.map((event, index) => {
                  const isSingle = filteredEvents.length === 1;
                  const actionLink = renderEventLink(event);
                  const actionSlot = actionLink ?? (
                    <button
                      type="button"
                      disabled
                      aria-disabled="true"
                      className="inline-flex w-fit cursor-not-allowed items-center justify-center rounded-lg border border-[#69D7FF]/20 bg-[#0B2038] px-5 py-2.5 text-sm font-medium leading-none text-[#6D8EA3]"
                    >
                      {event.ctaLabel ??
                        (event.status === "PAST" ? "Ended" : "Register")}
                    </button>
                  );
                  const safeImage =
                    event.image &&
                    (isSafeInternalHref(event.image) ||
                      isSafeExternalHref(event.image))
                      ? event.image
                      : null;
                  const showImage =
                    safeImage !== null && !failedImages[safeImage];

                  return (
                    <article
                      key={event.number}
                      data-event-item
                      className={`grid w-full grid-cols-1 overflow-hidden rounded-2xl border border-white/10 bg-[#071326] lg:grid-cols-2 ${
                        isSingle
                          ? "min-h-[420px] flex-1 sm:min-h-[460px] lg:min-h-[480px]"
                          : "lg:min-h-[380px]"
                      }`}
                    >
                      {/* Left 50% Panel — Details */}
                      <div className="flex flex-col justify-between gap-8 p-7 sm:p-10 lg:p-12">
                        <div>
                          {event.category && (
                            <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[#69D7FF]/20 bg-[#00A1E0]/10 px-3 py-1 text-xs font-medium text-[#69D7FF]">
                              <Tag
                                className="h-3.5 w-3.5 shrink-0"
                                aria-hidden="true"
                              />
                              {formatCategory(event.category)}
                            </span>
                          )}

                          <h3 className="mt-5 text-3xl font-semibold leading-[1.08] tracking-[-0.025em] text-white sm:text-4xl lg:text-5xl">
                            {event.title}
                          </h3>

                          <div className="mt-5 flex flex-col gap-2.5 text-sm text-white/75">
                            {event.date && (
                              <div className="flex items-center gap-2.5">
                                <Calendar
                                  className="h-4 w-4 shrink-0 text-white/45"
                                  aria-hidden="true"
                                />
                                <span>{event.date}</span>
                              </div>
                            )}

                            <div className="flex items-center gap-2.5">
                              <Clock
                                className={`h-4 w-4 shrink-0 ${
                                  event.status === "UPCOMING"
                                    ? "text-[#69D7FF]"
                                    : "text-white/40"
                                }`}
                                aria-hidden="true"
                              />
                              <span>
                                {event.status === "UPCOMING"
                                  ? "Upcoming"
                                  : "Past"}
                              </span>
                            </div>

                            {event.venue && (
                              <div className="flex items-center gap-2.5">
                                <MapPin
                                  className="h-4 w-4 shrink-0 text-white/45"
                                  aria-hidden="true"
                                />
                                <span>{event.venue}</span>
                              </div>
                            )}
                          </div>

                          <p className="mt-6 max-w-lg text-sm leading-relaxed text-white/60 sm:text-base">
                            {event.description}
                          </p>
                        </div>

                        {actionSlot && (
                          <div className="mt-auto pt-2">{actionSlot}</div>
                        )}
                      </div>

                      {/* Right 50% Panel — Visual Poster */}
                      <div
                        onPointerMove={handleTiltPointerMove}
                        onPointerLeave={handleTiltPointerReset}
                        onPointerCancel={handleTiltPointerReset}
                        className="relative min-h-[260px] overflow-hidden border-t border-white/10 bg-[#061A40] sm:min-h-[320px] lg:min-h-full lg:border-l lg:border-t-0"
                      >
                        <div
                          aria-hidden="true"
                          className="pointer-events-none absolute inset-0"
                          style={{
                            backgroundImage:
                              "linear-gradient(to right, rgba(255,255,255,0.05) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.05) 1px, transparent 1px)",
                            backgroundSize: "36px 36px",
                          }}
                        />
                        {showImage ? (
                          <div className="relative flex h-full min-h-[260px] items-center justify-center p-4 sm:min-h-[320px] sm:p-6 lg:min-h-full">
                            <div data-poster-inner>
                              <img
                                src={safeImage}
                                alt={
                                  event.imageAlt ?? `${event.title} event poster`
                                }
                                loading={index === 0 ? "eager" : "lazy"}
                                onError={() =>
                                  setFailedImages((prev) =>
                                    prev[safeImage]
                                      ? prev
                                      : { ...prev, [safeImage]: true }
                                  )
                                }
                                className="max-h-[440px] w-auto max-w-full rounded-lg border border-white/10 object-contain lg:max-h-[500px]"
                              />
                            </div>
                          </div>
                        ) : (
                          <div
                            aria-hidden="true"
                            className="pointer-events-none absolute inset-5 rounded-lg border border-white/10 sm:inset-7"
                          />
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </section>

      {/* =====================================================
          CTA
      ===================================================== */}
      <section className="relative overflow-hidden bg-[#0B5CAB] px-6 py-20 sm:px-10 lg:px-16">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.08]"
          style={{
            backgroundImage: `
              linear-gradient(rgba(255,255,255,0.5) 1px, transparent 1px),
              linear-gradient(90deg, rgba(255,255,255,0.5) 1px, transparent 1px)
            `,
            backgroundSize: "65px 65px",
          }}
        />

        <div className="relative mx-auto flex max-w-[1100px] flex-col items-center text-center">
          <p className="text-[9px] uppercase tracking-[0.35em] text-white/55">
            Bring an idea
          </p>

          <h2 className="mt-4 text-5xl font-black leading-[0.85] tracking-[-0.07em] sm:text-7xl lg:text-8xl">
            BUILD{" "}
            <span className="bg-gradient-to-r from-white to-[#BDEFFF] bg-clip-text pb-2 pr-2 text-transparent">
              SOMETHING.
            </span>
          </h2>

          <p className="mt-6 max-w-xl text-sm leading-6 text-white/60">
            Find a team, experiment and turn an idea into something real.
          </p>

          <Link
            href="https://forms.cloud.microsoft/r/uayWukJAGZ" target="_blank" rel="noopener noreferrer"
            onPointerMove={handleMagneticPointerMove}
            onPointerLeave={handleMagneticPointerReset}
            onPointerCancel={handleMagneticPointerReset}
            onBlur={handleMagneticPointerReset}
            className="group mt-7 inline-flex items-center gap-4 rounded-full bg-white px-7 py-3.5 text-sm font-bold text-[#061A40] transition duration-300 hover:-translate-y-1 hover:shadow-xl active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#69D7FF]/80 focus-visible:ring-offset-2 focus-visible:ring-offset-[#0B5CAB]"
          >
            JOIN SALESFORCE CAMPUS CLUB
            <ArrowRight
              className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1 motion-reduce:transform-none"
              aria-hidden="true"
            />
          </Link>
        </div>
      </section>

      <Footer />
    </main>
  );
}
