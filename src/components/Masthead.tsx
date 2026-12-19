import Link from "next/link";

export function Masthead() {
  return (
    <header className="bt-header">
      <div className="bt-container bt-header-inner">
        <Link href="/" className="bt-brand">
          <span className="bt-brand-mark" aria-hidden="true">
            BT
          </span>
          <span>Builder Trends</span>
        </Link>
        <nav className="bt-nav" aria-label="Primary navigation">
          <Link href="/explore">Explore</Link>
          <Link href="/collections">Collections</Link>
          <Link href="/methodology">Methodology</Link>
          <Link href="/submit" className="bt-nav-cta">
            Share an example
          </Link>
        </nav>
      </div>
    </header>
  );
}
