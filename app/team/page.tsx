"use client";

import Image from "next/image";
import { useEffect, useRef } from "react";

import SiteHeader from "@/components/header/SiteHeader";
import Footer from "@/components/footer/Footer";

// Add `image: "/images/..."` to a member to cover their hexagon with a photo.
const team: {
  name: string;
  designation: string;
  description: string;
  image?: string;
}[] = [
  {
    name: "Sahana Hari",
    designation: "Chair Person",
    description:
      "Guides the club's direction, brings people together and keeps the community moving forward.",
  },
  {
    name: "Vineet Kashyap",
    designation: "Vice Chair",
    description:
      "Supports the club's vision and helps turn ideas, plans and activities into action.",
  },
  {
    name: "Jyothsna V",
    designation: "Vice Chair",
    description:
      "Supports the club's vision and helps turn ideas, plans and activities into action.",
  },
  {
    name: "Bhamini V",
    designation: "Secretary",
    description:
      "Keeps communication, coordination and the day-to-day rhythm of the club organized.",
  },
  {
    name: "Lohit G",
    designation: "Secretary",
    description:
      "Keeps communication, coordination and the day-to-day rhythm of the club organized.",
  },
  {
    name: "Chittesh D P",
    designation: "Tech Lead",
    description:
      "Drives technical exploration, builds and hands-on learning across Salesforce, AI and emerging technologies.",
  },
  {
    name: "Anaswar Mahesh",
    designation: "Resources and Operations",
    description:
      "Looks after learning resources, tools and the day-to-day operations of the club.",
  },
  {
    name: "Dishitha V",
    designation: "PR & Outreach",
    description:
      "Helps Salesforce Campus Club connect with the wider community through communication, outreach and collaborations.",
  },
  {
    name: "V M Nitesh",
    designation: "PR & Outreach",
    description:
      "Helps Salesforce Campus Club connect with the wider community through communication, outreach and collaborations.",
  },
  {
    name: "Vedaj J Padman",
    designation: "Faculty Mentor",
    description:
      "Guides and mentors the club as a member of the faculty.",
  },
  {
    name: "Divya Bharathi P",
    designation: "Faculty Mentor",
    description:
      "Guides and mentors the club as a member of the faculty.",
  },
];

const HEXAGON = "[clip-path:polygon(25%_0,75%_0,100%_50%,75%_100%,25%_100%,0_50%)]";

const members = team.filter((member) => member.designation !== "Faculty Mentor");
const mentors = team.filter((member) => member.designation === "Faculty Mentor");

function HexTile({ member, shade }: { member: (typeof team)[number]; shade: number }) {
    // White backing shows as the focus ring, since clip-path cuts off outlines.
  return (
      <div
        tabIndex={0}
        className={`group @container pointer-events-auto relative h-full w-full focus:outline-none focus-visible:bg-white ${HEXAGON}`}
      >
        <div className={`absolute inset-0 group-focus-visible:inset-1 ${HEXAGON}`}>
          {member.image ? (
            <Image
              src={member.image}
              alt=""
              fill
              sizes="(min-width: 1024px) 290px, (min-width: 640px) 330px, 55vw"
              className="object-cover"
            />
          ) : (
            <div
              aria-hidden="true"
              className={`flex h-full flex-col items-center justify-center px-[14%] text-center ${shade % 2 ? "bg-[#0B3A6E]" : "bg-[#102A52]"}`}
            >
              <span className="text-4xl font-black tracking-tight text-[#69D7FF] sm:text-6xl">
                {member.name.split(" ").slice(0, 2).map((part) => part[0]).join("")}
              </span>
              <span className="mt-2 text-xs font-semibold leading-tight sm:text-sm">
                {member.name}
              </span>
            </div>
          )}

          <div className="absolute inset-0 flex flex-col items-center justify-center bg-[#0B5CAB]/[0.97] px-[17%] text-center opacity-0 transition-opacity duration-300 group-hover:opacity-100 group-focus:opacity-100">
            <h2 className="text-sm font-bold leading-tight @min-[240px]:text-lg">
              {member.name}
            </h2>
            <p className="mt-1 text-[11px] font-semibold leading-tight @min-[240px]:text-xs">
              {member.designation}
            </p>
            <p className="sr-only text-xs leading-4 @min-[240px]:not-sr-only @min-[240px]:mt-2">
              {member.description}
            </p>
          </div>
        </div>
      </div>
  );
}

// Desktop staircase, [column, half-row], leaving the top right free for the heading.
// One cell per member; add a cell when adding a member.
const DESKTOP_CELLS = [
  [2, 1], [1, 2], [3, 2], [2, 3], [4, 3], [1, 4],
  [3, 4], [5, 4], [2, 5],
];

function cellVars(i: number) {
  // Three columns: the middle one sits half a tile lower; a lone last tile moves right (4/3/4).
  const lone = i === members.length - 1 && i % 3 === 1;
  const col3 = lone ? 3 : (i % 3) + 1;
  const [col5, row5] = DESKTOP_CELLS[i];

  return {
    "--c2": (i % 2) + 1,
    "--r2": Math.floor(i / 2) * 2 + 1 + (i % 2),
    "--c3": col3,
    "--r3": Math.floor(i / 3) * 2 + 1 + (col3 === 2 ? 1 : 0),
    "--c5": col5,
    "--r5": row5,
  } as React.CSSProperties;
}

export default function TeamPage() {
  const philosophyBgRef = useRef<HTMLDivElement | null>(null);

  // Scroll parallax for the philosophy section.
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const update = () => {
      raf = 0;
      const rect = philosophyBgRef.current?.parentElement?.getBoundingClientRect();
      if (philosophyBgRef.current && rect) {
        const progress = (window.innerHeight - rect.top) / (window.innerHeight + rect.height);
        philosophyBgRef.current.style.transform = `translateY(${(progress - 0.5) * -60}px)`;
      }
    };
    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(update);
    };
    update();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);

  return (
    <main className="overflow-x-clip bg-[#0A0F1D] text-white">
      <SiteHeader />

      {/* =====================================================
          HONEYCOMB
      ===================================================== */}
      <section className="relative overflow-hidden bg-black px-4 pb-20 pt-28 sm:px-8 lg:pb-28">
        {/* Watermark: grayscale + invert turns the logo's white box black */}
        <Image
          src="/images/club logo.jpg"
          alt=""
          width={900}
          height={900}
          className="pointer-events-none absolute left-1/2 top-24 w-[min(900px,110%)] max-w-none -translate-x-1/2 opacity-[0.16] grayscale invert"
        />

        <div className="@container relative mx-auto max-w-[1200px]">
          <div
            className="
              relative
              [--g:8px]
              [--h:calc(var(--w)*0.866)]
              [--hr:calc((var(--h)+var(--g))/2)]
              [--p:calc(var(--w)*0.75+var(--g)*0.866)]
              [--w:calc((100cqw-var(--g)*0.866)/1.75)]
              sm:[--w:min(330px,calc((100cqw-var(--g)*1.732)/2.5))]
              lg:[--w:min(290px,calc((100cqw-var(--g)*3.464)/4))]
            "
          >
            <h1 className="mb-10 pb-2 pr-3 text-5xl font-black uppercase leading-[0.9] tracking-[-0.08em] text-[#1E4E9C] sm:text-6xl lg:absolute lg:right-0 lg:top-0 lg:mb-0 lg:text-center lg:text-[length:calc(var(--w)*0.26)]">
  Team <span className="block">2026</span>
</h1>



            <ul className="mx-auto grid w-fit auto-rows-[var(--hr)] grid-cols-[repeat(2,var(--p))] pr-[calc(var(--w)-var(--p))] sm:grid-cols-[repeat(3,var(--p))] lg:grid-cols-[repeat(5,var(--p))]">
              {members.map((member, i) => (
                <li
                  key={member.name}
                  style={cellVars(i)}
                  className="pointer-events-none col-start-(--c2) row-start-(--r2) row-span-2 h-(--h) w-(--w) sm:col-start-(--c3) sm:row-start-(--r3) lg:col-start-(--c5) lg:row-start-(--r5)"
                >
                  <HexTile member={member} shade={i} />
                </li>
              ))}
            </ul>
          </div>
        </div>
      </section>

      {/* =====================================================
          FACULTY MENTORS
      ===================================================== */}
      <section className="bg-[#F7F4EE] px-6 py-20 text-[#141B2A] sm:px-10 lg:px-16 lg:py-24">
        <div className="mx-auto max-w-[1000px]">
          <h2 className="text-3xl font-black tracking-tight sm:text-4xl">
            Faculty Mentors
          </h2>
          <ul className="mt-8 grid border-t border-[#141B2A]/15 md:grid-cols-2 md:gap-x-12">
            {mentors.map((member) => (
              <li key={member.name} className="flex items-center gap-5 border-b border-[#141B2A]/15 py-6">
                <div aria-hidden="true" className="relative flex h-20 w-20 shrink-0 items-center justify-center overflow-hidden rounded-full border-2 border-[#0B5CAB] text-xl font-bold text-[#0B5CAB]">
                  {member.image ? (
                    <Image src={member.image} alt="" fill sizes="80px" className="object-cover" />
                  ) : (
                    member.name.split(" ").slice(0, 2).map((part) => part[0]).join("")
                  )}
                </div>
                <div className="min-w-0">
                  <h3 className="text-xl font-bold leading-tight">{member.name}</h3>
                  <p className="mt-1 text-base leading-6 text-[#141B2A]/70">{member.description}</p>
                </div>
              </li>
            ))}
          </ul>
        </div>
      </section>
      <Footer />

    </main>
  );
}
