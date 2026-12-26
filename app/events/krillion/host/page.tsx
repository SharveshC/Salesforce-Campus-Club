import type { Metadata } from "next";
import HostApp from "../apps/web/src/host/HostApp";

export const metadata: Metadata = {
  title: "Krillion host",
  robots: { index: false },
};

export default function KrillionHostPage() {
  return <HostApp />;
}
