import type { Metadata } from "next";
import {
  Source_Serif_4,
  Schibsted_Grotesk,
  JetBrains_Mono,
} from "next/font/google";
import { Masthead } from "@/components/Masthead";
import "./globals.css";

const serif = Source_Serif_4({
  subsets: ["latin"],
  variable: "--font-serif",
  display: "swap",
});

const sans = Schibsted_Grotesk({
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
    default: "Builder Trends · Emerging software development practices",
    template: "%s · Builder Trends",
  },
  description:
    "Discover the granular, emerging practices, workflows, and techniques changing how product managers, designers, and software engineers build software.",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en-GB"
      className={`${serif.variable} ${sans.variable} ${mono.variable}`}
    >
      <body>
        <Masthead />
        <main className="hs-main">{children}</main>
        <footer className="hs-footer">
          <div
            className="hs-container"
            style={{
              display: "flex",
              justifyContent: "space-between",
              flexWrap: "wrap",
              gap: "12px",
            }}
          >
            <div>
              <strong>Builder Trends</strong> · Evidence-backed practice
              intelligence across product, design, and engineering.
            </div>
            <div>
              Every published practice is traceable to attributable public
              observations. No fabricated historical trends.
            </div>
          </div>
        </footer>
      </body>
    </html>
  );
}
