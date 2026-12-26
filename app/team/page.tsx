import Image from "next/image";

import SiteHeader from "@/components/header/SiteHeader";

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
    designation: "Faculty Coordinator",
    description:
      "Guides and coordinates the club as a member of the faculty.",
  },
  {
    name: "Divya Bharathi P",
    designation: "Faculty Coordinator",
    description:
      "Guides and coordinates the club as a member of the faculty.",
  },
];

const HEXAGON = "[clip-path:polygon(25%_0,75%_0,100%_50%,75%_100%,25%_100%,0_50%)]";

const members = team.filter((member) => member.designation !== "Faculty Coordinator");
const coordinators = team.filter((member) => member.designation === "Faculty Coordinator");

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
  return (
    <main className="overflow-x-clip bg-black text-white">
      <SiteHeader />

      {/* =====================================================
          HONEYCOMB + FACULTY COORDINATORS
          Shared black canvas with a sticky centered club-logo watermark.
      ===================================================== */}
      <div className="relative bg-black">
        {/* Watermark: sticky keeps the logo anchored while scrolling through team + faculty */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-0"
        >
          <div className="sticky top-0 flex h-[100svh] items-center justify-center overflow-hidden bg-black">
            {/* grayscale + invert turns the logo's white box black; mix-blend-screen keeps pure black */}
            <Image
              src="/images/club logo.jpg"
              alt=""
              width={900}
              height={900}
              priority
              className="w-[min(860px,92vw)] max-w-none opacity-[0.12] grayscale invert mix-blend-screen"
            />
          </div>
        </div>

        <section className="relative z-10 flex min-h-[100svh] items-center px-4 pb-16 pt-28 sm:px-8 lg:pb-24">
          <div className="@container mx-auto w-full max-w-[1200px]">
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
              <h1 className="mb-10 text-5xl font-light uppercase leading-[1.2] tracking-[0.14em] text-[#69D7FF] sm:text-6xl lg:absolute lg:right-0 lg:top-0 lg:mb-0 lg:text-center lg:text-[length:calc(var(--w)*0.26)]">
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

        <section className="relative z-10 px-4 pb-24 pt-6 sm:px-8 lg:pb-32 lg:pt-8">
          <div className="@container mx-auto max-w-[1200px] text-center">
            <h2 className="text-3xl font-light uppercase tracking-[0.14em] text-[#69D7FF] sm:text-4xl lg:text-5xl">
              Faculty Coordinators
            </h2>

            <ul
              className="
                mx-auto mt-12 flex flex-wrap items-center justify-center gap-6 sm:gap-10
                [--w:min(260px,42cqw)]
                sm:[--w:270px]
                lg:[--w:290px]
                [--h:calc(var(--w)*0.866)]
              "
            >
              {coordinators.map((member, i) => (
                <li
                  key={member.name}
                  className="pointer-events-none h-(--h) w-(--w)"
                >
                  <HexTile member={member} shade={i} />
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Scroll runway so Faculty Coordinators scrolls off and leaves only the centered club logo */}
        <div aria-hidden="true" className="h-[100svh]" />
      </div>
    </main>
  );
}
