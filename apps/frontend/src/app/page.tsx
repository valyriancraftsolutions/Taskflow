import { AccountPanel } from "./_components/account-panel";
import { DashboardOverview } from "./_components/dashboard-overview";
import { WorkspaceShell } from "./_components/workspace-shell";

function SparkIcon() {
  return (
    <svg
      aria-hidden="true"
      width="30"
      height="30"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <>
        <path d="m12 3 1.9 5.8L20 11l-6.1 2.2L12 19l-1.9-5.8L4 11l6.1-2.2L12 3z" />
        <path d="m19 14 .9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9L19 14z" />
      </>
    </svg>
  );
}

export default function Home() {
  return (
    <WorkspaceShell active="Dashboard">
      <main className="dashboard-content" id="main-content">
        <section className="welcome-section" aria-labelledby="welcome-title">
          <div>
            <div className="eyebrow">
              <span className="eyebrow-line" />
              YOUR TEAM&apos;S WORKSPACE
            </div>
            <h1 id="welcome-title">Make room for great work.</h1>
            <p className="welcome-description">
              A calmer place to plan projects, move work forward, and keep
              everyone in sync.
            </p>
          </div>
          <div className="welcome-art" aria-hidden="true">
            <div className="art-orbit art-orbit-outer" />
            <div className="art-orbit art-orbit-inner" />
            <div className="art-core"><SparkIcon /></div>
            <span className="art-node art-node-one" />
            <span className="art-node art-node-two" />
            <span className="art-node art-node-three" />
          </div>
        </section>

        <DashboardOverview />

        <AccountPanel />

        <footer className="dashboard-footer">
          <span>Organize Work. Track Progress. Deliver Better.</span>
          <span>TaskFlow <span className="footer-separator">·</span> ValyrianCraft</span>
        </footer>
      </main>
    </WorkspaceShell>
  );
}
