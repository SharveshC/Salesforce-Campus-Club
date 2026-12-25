"use client";

import Link from "next/link";
import { useState } from "react";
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

const pointerTranslateClasses = [
  "translate-x-0",
  "translate-x-full",
  "translate-x-[200%]",
] as const;

function formatCategory(category: string) {
  return category.charAt(0).toUpperCase() + category.slice(1).toLowerCase();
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
  `;

  if (isSafeInternalHref(href)) {
    return (
      <Link
        href={href}
        aria-label={`View ${title}`}
        className={linkClassName}
      >
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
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
        className={linkClassName}
      >
        <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </a>
    );
  }

  return null;
}

export default function EventsPage() {
  const [activeFilter, setActiveFilter] = useState<Filter>("ALL");

  const activeIndex = Math.max(0, filters.indexOf(activeFilter));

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
          <h2 className="text-3xl font-semibold tracking-[-0.02em] text-white sm:text-4xl">
            Events
          </h2>

          {/* Drafting Ruler Filter Dial */}
          <div className="mt-8">
            <div
              role="group"
              aria-label="Filter events"
              className="grid grid-cols-3"
            >
              {filters.map((filter) => {
                const isActive = activeFilter === filter;

                return (
                  <button
                    key={filter}
                    type="button"
                    aria-pressed={isActive}
                    onClick={() => setActiveFilter(filter)}
                    className={`
                      flex
                      w-full
                      flex-col
                      items-center
                      gap-2
                      pt-2
                      font-mono
                      text-xs
                      font-medium
                      transition-colors
                      duration-200
                      focus-visible:outline-none
                      focus-visible:ring-2
                      focus-visible:ring-[#69D7FF]/70
                      sm:text-sm
                      ${
                        isActive
                          ? "text-white"
                          : "text-white/45 hover:text-white/80"
                      }
                    `}
                  >
                    <span>{filterLabels[filter]}</span>
                    <span
                      aria-hidden="true"
                      className={`h-2.5 w-px transition-colors duration-200 ${
                        isActive ? "bg-[#69D7FF]" : "bg-white/25"
                      }`}
                    />
                  </button>
                );
              })}
            </div>

            <div aria-hidden="true" className="h-px w-full bg-white/20" />
            <div
              aria-hidden="true"
              className="h-2 w-full"
              style={{
                backgroundImage:
                  "repeating-linear-gradient(to right, rgba(255,255,255,0.16) 0 1px, transparent 1px 24px)",
              }}
            />

            <div
              aria-hidden="true"
              className="relative h-3.5 w-full overflow-hidden"
            >
              <div
                className={`absolute left-0 top-0 flex w-1/3 justify-center transition-transform duration-300 ease-out ${pointerTranslateClasses[activeIndex]}`}
              >
                <span className="mt-0.5 h-0 w-0 border-x-[5px] border-b-[7px] border-x-transparent border-b-[#69D7FF]" />
              </div>
            </div>
          </div>

          {/* Open Metro Route Spine */}
          <div className="mt-10 sm:mt-14">
            {filteredEvents.length === 0 ? (
              <div className="grid grid-cols-[24px_1fr] gap-x-4 py-2 md:grid-cols-[190px_56px_1fr] md:gap-x-0">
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
            className="mt-7 inline-flex items-center gap-4 rounded-full bg-white px-7 py-3.5 text-sm font-bold text-[#061A40] transition duration-300 hover:-translate-y-1 hover:shadow-xl"
          >
            JOIN SALESFORCE CAMPUS CLUB
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Link>
        </div>
      </section>

      <Footer />
    </main>
  );
}
