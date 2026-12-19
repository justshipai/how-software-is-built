import Link from "next/link";

export function Masthead() {
  return (
    <header className="hs-masthead">
      <div className="hs-container hs-masthead-inner">
        <Link href="/" className="hs-wordmark">
          How software is built
          <span className="hs-wordmark-tag">PILOT v1.0</span>
        </Link>
        <nav className="hs-nav" aria-label="Primary navigation">
          <Link href="/explore">Explore</Link>
          <Link href="/explore?sort=momentum">Trending</Link>
          <Link href="/collections">Collections</Link>
          <Link href="/methodology">Methodology</Link>
          <Link href="/submit">Submit</Link>
          <Link href="/admin">Admin</Link>
        </nav>
      </div>
    </header>
  );
}
