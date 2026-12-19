import type { Metadata } from "next";
import { Manrope, JetBrains_Mono } from "next/font/google";
import { Masthead } from "@/components/Masthead";
import "./globals.css";

const manrope = Manrope({
  subsets: ["latin"],
  variable: "--font-sans",
  display: "swap",
});

const mono = JetBrains_Mono({
  subsets: ["latin"],
  variable: "--font-mono",
  display: "swap",
});

export const metadata: Metadata = {
  title: {
    default: "Builder Trends · How software is being built is changing",
    template: "%s · Builder Trends",
  },
  description:
    "Discover how product managers, designers and engineers are using AI in their everyday work. Real examples from real practitioners.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en-GB" className={`${manrope.variable} ${mono.variable}`}>
      <body>
        <Masthead />
        <main className="bt-main">{children}</main>
        <footer className="bt-footer">
          <div className="bt-container bt-footer-inner">
            <div>
              <strong style={{ color: "var(--bt-ink)" }}>Builder Trends</strong>{" "}
              · Real examples of how product, design and engineering teams are
              changing how software is built.
            </div>
            <div>
              Every practice is grounded in public practitioner sources.
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
