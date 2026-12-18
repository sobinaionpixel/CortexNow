import EngagementsClient from "./EngagementsClient";

// This route loads its data in the browser, so it is intentionally allowed to
// block while the client component initializes instead of being dropped by
// Next.js Instant Navigation validation.
export const instant = false;

export default function EngagementsPage() {
  return <EngagementsClient />;
}
