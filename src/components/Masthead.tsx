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
      </div>
    </header>
  );
}
