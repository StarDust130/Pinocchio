import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import { Geist, Geist_Mono, Instrument_Serif } from "next/font/google";
import { Header } from "@/components/notebook/header";

const geist = Geist({ subsets: ["latin"], variable: "--type-sans" });
const mono = Geist_Mono({ subsets: ["latin"], variable: "--type-mono" });
const serif = Instrument_Serif({
  subsets: ["latin"],
  weight: "400",
  style: ["normal", "italic"],
  variable: "--type-serif",
});

export const metadata: Metadata = {
  title: "Pinocchio — Every claim needs proof",
  description: "Find the facts behind every answer.",
  icons: { icon: "/puppet-mark.svg" },
};

const themeScript = `try{const t=localStorage.getItem("pinocchio-theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch{}`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={`${geist.variable} ${mono.variable} ${serif.variable}`}
    >
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <a className="skip-link" href="#main">
          Skip to content
        </a>
        <Header />
        {children}
      </body>
    </html>
  );
}
