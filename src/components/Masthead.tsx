import Link from "next/link";

export function Masthead() {
  return (
    <header className="hs-masthead">
      <div className="hs-container hs-masthead-inner">
        <Link href="/" className="hs-wordmark">
          Builder Trends
        </Link>
        <nav className="hs-nav" aria-label="Primary navigation">
          <Link href="/explore">Explore</Link>
          <Link href="/collections">Collections</Link>
          <Link href="/methodology">Methodology</Link>
          <Link href="/submit">Share an example</Link>
        </nav>
      </div>
    </header>
  );
}
