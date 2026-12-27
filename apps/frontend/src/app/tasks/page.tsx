import { Suspense } from "react";

import { TaskWorkspace } from "../_components/task-workspace";

export default function TaskListPage() {
  return (
    <Suspense fallback={<main className="page-content"><p role="status">Loading tasks…</p></main>}>
      <TaskWorkspace initialView="list" />
    </Suspense>
  );
}
