import localFont from "next/font/local";

/**
 * Jersey 10, bundled under the SIL Open Font License (see assets/Jersey10-OFL.txt).
 * Picked because its digits and capitals stay distinct in game codes and scores.
 */
export const pixelFont = localFont({
  src: "./assets/Jersey10.woff2",
  weight: "400",
  display: "swap",
  // The face is drawn small for its point size; this brings it level with the fallback.
  declarations: [{ prop: "size-adjust", value: "120%" }],
});
