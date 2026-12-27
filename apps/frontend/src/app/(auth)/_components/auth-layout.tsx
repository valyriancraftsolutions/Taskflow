import Link from "next/link";

export function AuthLayout({
  children,
  description,
  title,
}: {
  children: React.ReactNode;
  description: string;
  title: string;
}) {
  return (
    <main className="auth-page">
      <Link className="auth-brand" href="/" aria-label="TaskFlow home">
        <span className="brand-mark">T</span>
        <span className="brand-copy">
          <strong>taskflow</strong>
          <span>by ValyrianCraft</span>
        </span>
      </Link>
      <section className="auth-card" aria-labelledby="auth-title">
        <span className="setup-kicker">TaskFlow workspace</span>
        <h1 id="auth-title">{title}</h1>
        <p className="auth-description">{description}</p>
        {children}
      </section>
      <p className="auth-footer">Organize Work. Track Progress. Deliver Better.</p>
    </main>
  );
}
