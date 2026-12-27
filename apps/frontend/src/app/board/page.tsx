import { Suspense } from "react";

import { TaskWorkspace } from "../_components/task-workspace";

export default function BoardPage() {
  return (
    <Suspense fallback={<main className="page-content"><p role="status">Loading board…</p></main>}>
      <TaskWorkspace initialView="board" />
    </Suspense>
  );
}
