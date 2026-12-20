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
    default: "Builder Trends",
    template: "%s · Builder Trends",
  },
  description:
    "Discover emerging techniques, tools and ways of building software.",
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
        {children}
      </body>
    </html>
  );
}
