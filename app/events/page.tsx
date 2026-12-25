"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { ArrowRight } from "lucide-react";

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
  featured?: boolean;
};

const events: EventItem[] = [
  {
    number: "01",
    status: "UPCOMING",
    category: "GAME NIGHT",
    title: "Krillion",
    description:
      "A live club game night with rounds where players join from their phones via QR code.",
    date: "First week of January 2027",
    featured: true,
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

function handleMagneticPointerMove(event: React.PointerEvent<HTMLElement>) {
  if (!canUsePointerMotion()) {
    return;
  }

  const el = event.currentTarget;
  const rect = el.getBoundingClientRect();
  const offsetX = Math.max(
    -6,
    Math.min(6, (event.clientX - (rect.left + rect.width / 2)) * 0.18)
  );
  const offsetY = Math.max(
    -4,
    Math.min(4, (event.clientY - (rect.top + rect.height / 2)) * 0.18)
  );

  el.style.transition = "transform 100ms ease-out";
  el.style.transform = `translate3d(${offsetX.toFixed(2)}px, ${offsetY.toFixed(2)}px, 0)`;
}

function handleMagneticPointerReset(event: React.PointerEvent<HTMLElement>) {
  const el = event.currentTarget;
  el.style.transition = "transform 220ms cubic-bezier(0.22, 1, 0.36, 1)";
  el.style.transform = "";
}

function isSafeInternalHref(href: string) {
  return (
    href.startsWith("/") &&
    !href.startsWith("//") &&
    !href.toLowerCase().startsWith("/events/krillion/host")
  );
}

function isSafeExternalHref(href: string) {
  try {
    return new URL(href).protocol === "https:";
  } catch {
    return false;
  }
}

function renderEventLink(href: string, title: string, sizeClass: string) {
  const linkClassName = `
    group
    flex
    ${sizeClass}
    shrink-0
    items-center
    justify-center
    rounded-full
    border
    border-white/10
    text-white/40
    transition
    duration-300
    hover:border-[#69D7FF]/40
    hover:text-[#69D7FF]
    active:scale-[0.97]
    motion-reduce:active:scale-100
  `;

  if (isSafeInternalHref(href)) {
    return (
      <Link
        href={href}
        aria-label={`View ${title}`}
        onPointerMove={handleMagneticPointerMove}
        onPointerLeave={handleMagneticPointerReset}
        onPointerCancel={handleMagneticPointerReset}
        className={linkClassName}
      >
        <ArrowRight
          className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1 motion-reduce:transform-none"
          aria-hidden="true"
        />
      </Link>
    );
  }

  if (isSafeExternalHref(href)) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer"
        aria-label={`Open ${title}`}
        onPointerMove={handleMagneticPointerMove}
        onPointerLeave={handleMagneticPointerReset}
        onPointerCancel={handleMagneticPointerReset}
        className={linkClassName}
      >
        <ArrowRight
          className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-1 motion-reduce:transform-none"
          aria-hidden="true"
        />
      </a>
    );
  }

  return null;
}

export default function EventsPage() {
  const [activeFilter, setActiveFilter] = useState<Filter>("ALL");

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
    if (!el) {
      return;
    }

    if (prefersReducedMotion()) {
      el.style.transform = "scaleX(1)";
      return;
    }

    const rafId = window.requestAnimationFrame(() => {
      el.style.transform = "scaleX(1)";
    });

    return () => {
      window.cancelAnimationFrame(rafId);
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

    const state = tiltStateRef.current;
    const el = event.currentTarget;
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
    const ry = Math.max(-2.5, Math.min(2.5, vx * 2.2));
    const rx = Math.max(-2.5, Math.min(2.5, -vy * 2.2));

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

    if (state.activeEl === event.currentTarget) {
      state.activeEl = null;
    }

    const el = event.currentTarget;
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
      <section className="bg-[#050B18] px-6 py-16 sm:px-10 lg:px-16 lg:py-20">
        <div className="mx-auto max-w-[1500px]">
          {/* Header */}
          <div className="relative flex flex-col gap-4 pb-5 sm:flex-row sm:items-center sm:justify-between">
            <h2 className="text-3xl font-semibold tracking-[-0.02em] text-white sm:text-4xl">
              Events
            </h2>

            {/* Filter Segmented Button */}
            <div
              role="group"
              aria-label="Filter events"
              className="relative inline-grid grid-cols-3 self-start rounded-full border border-white/20 bg-[#050B18] p-[3px] sm:self-auto"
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
                    className={`relative z-10 rounded-full bg-transparent px-3 py-1.5 text-center text-xs leading-none whitespace-nowrap transition-colors duration-150 active:scale-[0.96] motion-reduce:active:scale-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#69D7FF]/70 focus-visible:ring-offset-2 focus-visible:ring-offset-[#050B18] sm:px-5 sm:py-2 sm:text-sm ${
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
              className="pointer-events-none absolute bottom-0 left-0 right-0 h-px origin-left scale-x-0 bg-white/10 transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:scale-x-100 motion-reduce:transition-none"
            />
          </div>

          {/* Open Metro Route Spine */}
          <div ref={resultsRef} className="mt-10 sm:mt-14">
            {filteredEvents.length === 0 ? (
              <div
                data-event-item
                className="grid grid-cols-[24px_1fr] gap-x-4 py-2 md:grid-cols-[190px_56px_1fr] md:gap-x-0"
              >
                <div className="hidden md:block" />
                <div
                  aria-hidden="true"
                  className="flex flex-col items-center pt-1"
                >
                  <span className="h-3 w-3 rounded-full border border-white/25 bg-[#050B18]" />
                  <span className="mt-2 h-8 w-0 border-l-2 border-dashed border-white/15" />
                </div>
                <p className="text-sm text-white/50">
                  No completed stops yet.
                </p>
              </div>
            ) : (
              <div>
                {filteredEvents.map((event, index) => {
                  const isFirst = index === 0;
                  const isLast = index === filteredEvents.length - 1;
                  const actionLink = event.href
                    ? renderEventLink(event.href, event.title, "h-10 w-10")
                    : null;

                  return (
                    <article
                      key={event.number}
                      data-event-item
                      onPointerMove={handleTiltPointerMove}
                      onPointerLeave={handleTiltPointerReset}
                      onPointerCancel={handleTiltPointerReset}
                      className="grid grid-cols-[24px_1fr] gap-x-4 md:grid-cols-[190px_56px_1fr] md:gap-x-0"
                    >
                      {/* Date & Venue */}
                      <div
                        className={`col-start-2 row-start-1 md:col-start-1 md:mb-0 md:pr-6 md:pt-0.5 md:text-right ${
                          event.date || event.venue ? "mb-1" : ""
                        }`}
                      >
                        {event.date && (
                          <p className="text-sm font-medium leading-snug text-white/70">
                            {event.date}
                          </p>
                        )}
                        {event.venue && (
                          <p className="mt-1 text-xs text-white/45">
                            {event.venue}
                          </p>
                        )}
                      </div>

                      {/* Route Spine */}
                      <div
                        aria-hidden="true"
                        className="relative col-start-1 row-span-2 row-start-1 flex flex-col items-center md:col-start-2 md:row-span-1"
                      >
                        {!isFirst && (
                          <span className="h-1.5 w-[2px] shrink-0 bg-white/20" />
                        )}
                        <div
                          className={`relative flex w-full items-center justify-center ${
                            isFirst ? "mt-1.5" : ""
                          }`}
                        >
                          <span
                            className={`z-10 h-3.5 w-3.5 shrink-0 rounded-full ${
                              event.status === "UPCOMING"
                                ? "border-2 border-[#69D7FF] bg-[#050B18]"
                                : "bg-white/75"
                            }`}
                          />
                          <span className="absolute left-1/2 hidden h-px w-5 translate-x-[7px] bg-white/25 md:block" />
                        </div>
                        {!isLast ? (
                          <span className="min-h-[2.5rem] w-[2px] flex-1 bg-white/20" />
                        ) : event.status === "UPCOMING" ? (
                          <span className="mt-1 h-16 w-0 border-l-2 border-dashed border-white/20" />
                        ) : (
                          <span className="mt-3 h-0.5 w-3 bg-white/25" />
                        )}
                      </div>

                      {/* Content */}
                      <div
                        className={`col-start-2 row-start-2 md:col-start-3 md:row-start-1 ${
                          isLast ? "pb-4" : "pb-12 sm:pb-14"
                        }`}
                      >
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                          <h3 className="text-2xl font-semibold leading-tight tracking-[-0.015em] text-white sm:text-[26px]">
                            {event.title}
                          </h3>
                          {event.category && (
                            <>
                              <span
                                className="text-white/30"
                                aria-hidden="true"
                              >
                                ·
                              </span>
                              <span className="text-sm font-medium text-white/55">
                                {formatCategory(event.category)}
                              </span>
                            </>
                          )}
                          <span
                            className={`text-xs font-medium ${
                              event.status === "UPCOMING"
                                ? "text-[#69D7FF]"
                                : "text-white/40"
                            }`}
                          >
                            {filterLabels[event.status]}
                          </span>
                        </div>

                        <p className="mt-2.5 max-w-xl text-sm leading-relaxed text-white/60 sm:text-[15px]">
                          {event.description}
                        </p>

                        {actionLink && (
                          <div className="mt-3">{actionLink}</div>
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
            className="group mt-7 inline-flex items-center gap-4 rounded-full bg-white px-7 py-3.5 text-sm font-bold text-[#061A40] transition duration-300 hover:-translate-y-1 hover:shadow-xl active:scale-[0.97] motion-reduce:active:scale-100"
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
