import { Suspense } from "react";
import { AgentPerformanceView } from "./_components/AgentPerformanceView";

/* Route: /agent-performance. Suspense: the view reads the period from the URL. */
export default function AgentPerformancePage() {
  return (
    <Suspense>
      <AgentPerformanceView />
    </Suspense>
  );
}
