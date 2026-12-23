"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight } from "lucide-react";

import SiteHeader from "@/components/header/SiteHeader";
import Footer from "@/components/footer/Footer";

const events = [
  {
    number: "01",
    category: "WORKSHOP",
    title: "Agentforce Workshop",
    description:
      "Hands-on sessions exploring Salesforce, Agentforce and AI-powered development.",
    featured: true,
  },
  {
    number: "02",
    category: "BUILD",
    title: "Build Sessions",
    description:
      "Turn ideas into working projects through experimentation and collaboration.",
    featured: false,
  },
  {
    number: "03",
    category: "COMMUNITY",
    title: "Community Meetups",
    description:
      "Learn together, exchange ideas and meet people building with technology.",
    featured: false,
  },
  {
    number: "04",
    category: "COMPETE",
    title: "Hackathons",
    description:
      "Team up, solve challenges and turn ambitious ideas into working prototypes.",
    featured: false,
  },
];

const filters = [
  "ALL",
  "UPCOMING",
  "PAST"
];

export default function EventsPage() {
  const [activeFilter, setActiveFilter] = useState("ALL");

  const filteredEvents =
    activeFilter === "ALL"
      ? events
      : events.filter((event) => event.category === activeFilter);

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
      <section className="bg-[#061226] px-6 py-16 sm:px-10 lg:px-16 lg:py-20">
        <div className="mx-auto max-w-[1500px]">
          {/* Header */}
          <div className="flex flex-col gap-6 border-b border-white/10 pb-8 lg:flex-row lg:items-end lg:justify-between">
            <div>
              <p className="text-[9px] font-semibold uppercase tracking-[0.35em] text-[#69D7FF]">
                Explore
              </p>

              <h2 className="mt-2 text-5xl font-black leading-none tracking-[-0.06em] sm:text-6xl lg:text-7xl">
                EVENTS.
              </h2>
            </div>

            {/* Filters */}
            <div className="flex flex-wrap gap-2">
              {filters.map((filter) => (
                <button
                  key={filter}
                  onClick={() => setActiveFilter(filter)}
                  className={`
                    rounded-full
                    border
                    px-4
                    py-2
                    text-[8px]
                    font-semibold
                    tracking-[0.18em]
                    transition
                    duration-300
                    ${
                      activeFilter === filter
                        ? "border-[#69D7FF]/50 bg-[#00A1E0]/10 text-[#69D7FF]"
                        : "border-white/10 text-white/30 hover:border-white/25 hover:text-white/60"
                    }
                  `}
                >
                  {filter}
                </button>
              ))}
            </div>
          </div>

          {/* =================================================
              FEATURED EVENT
          ================================================= */}
          <div className="mt-8">
            {filteredEvents
              .filter((event) => event.featured)
              .map((event) => (
                <article
                  key={event.number}
                  className="
                    group
                    relative
                    min-h-[380px]
                    overflow-hidden
                    rounded-[26px]
                    border
                    border-white/10
                    bg-[#08182D]
                    transition
                    duration-500
                    hover:border-[#69D7FF]/30
                  "
                >
                  {/* Accent */}
                  <div className="absolute left-0 right-0 top-0 h-px bg-[#69D7FF]" />

                  {/* Glow */}
                  <div className="absolute -right-32 -top-32 h-[450px] w-[450px] rounded-full bg-[#00A1E0]/10 blur-[100px] transition duration-700 group-hover:bg-[#00A1E0]/15" />

                  <div className="relative flex h-full min-h-[380px] flex-col justify-between p-7 sm:p-10 lg:p-12">
                    <div className="flex items-start justify-between">
                      <span className="text-[9px] tracking-[0.2em] text-white/25">
                        {event.number}
                      </span>

                      <span className="text-[9px] font-semibold tracking-[0.3em] text-[#69D7FF]/70">
                        {event.category}
                      </span>
                    </div>

                    <div>
                      <h3 className="max-w-5xl text-[clamp(1.8rem,8vw,3rem)] font-black leading-[0.9] tracking-[-0.06em] sm:text-6xl lg:text-[5.5vw]">
                        AGENTFORCE
                        <br />
                        <span className="text-white/20">WORKSHOP.</span>
                      </h3>

                      <div className="mt-6 flex flex-col gap-6 sm:flex-row sm:items-end sm:justify-between">
                        <p className="max-w-xl text-sm leading-6 text-white/40 sm:text-base">
                          {event.description}
                        </p>

                        <button
                          className="
                            flex
                            h-12
                            w-12
                            shrink-0
                            items-center
                            justify-center
                            rounded-full
                            border
                            border-white/10
                            text-white/40
                            transition
                            duration-300
                            group-hover:border-[#69D7FF]/40
                            group-hover:text-[#69D7FF]
                          "
                        >
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  </div>
                </article>
              ))}
          </div>

          {/* =================================================
              SMALL EVENTS
          ================================================= */}
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            {filteredEvents
              .filter((event) => !event.featured)
              .map((event) => (
                <article
                  key={event.number}
                  className="
                    group
                    relative
                    min-h-[280px]
                    overflow-hidden
                    rounded-[26px]
                    border
                    border-white/10
                    bg-[#08182D]
                    transition
                    duration-500
                    hover:-translate-y-1
                    hover:border-white/20
                  "
                >
                  {/* Accent */}
                  <div
                    className={`
                      absolute
                      left-0
                      right-0
                      top-0
                      h-px
                      ${
                        event.category === "BUILD"
                          ? "bg-[#8B5CF6]"
                          : event.category === "COMPETE"
                            ? "bg-[#00A1E0]"
                            : "bg-white/20"
                      }
                    `}
                  />

                  <div className="flex h-full min-h-[280px] flex-col justify-between p-7 sm:p-9">
                    <div className="flex items-start justify-between">
                      <span className="text-[9px] tracking-[0.2em] text-white/20">
                        {event.number}
                      </span>

                      <span className="text-[8px] font-semibold tracking-[0.3em] text-white/30">
                        {event.category}
                      </span>
                    </div>

                    <div>
                      <h3 className="text-3xl font-black tracking-[-0.05em] sm:text-4xl">
                        {event.title}
                      </h3>

                      <p className="mt-4 max-w-lg text-sm leading-6 text-white/35">
                        {event.description}
                      </p>
                    </div>

                    <div className="mt-8 flex items-center justify-between">
                      <span className="text-[8px] uppercase tracking-[0.25em] text-[#69D7FF]/50">
                        SALESFORCE CAMPUS CLUB
                      </span>

                      <span className="flex h-10 w-10 items-center justify-center rounded-full border border-white/10 text-white/40 transition duration-300 group-hover:border-[#69D7FF]/40 group-hover:text-[#69D7FF]">
                        <ArrowRight className="h-4 w-4" aria-hidden="true" />
                      </span>
                    </div>
                  </div>
                </article>
              ))}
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
