"use client";

import { ArrowUpRight, Moon, Sun } from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function Header() {
  const pathname = usePathname();
  function changeTheme() {
    const root = document.documentElement;
    const dark =
      root.dataset.theme === "dark" ||
      (!root.dataset.theme &&
        matchMedia("(prefers-color-scheme: dark)").matches);
    const theme = dark ? "light" : "dark";
    root.dataset.theme = theme;
    try {
      localStorage.setItem("pinocchio-theme", theme);
    } catch {
      /* A blocked preference stays in memory. */
    }
  }

  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="brand" aria-label="Pinocchio home">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/puppet-mark.svg" width={39} height={39} alt="" />
          <span>
            Pinocchio<span className="brand-period">.</span>
          </span>
        </Link>
        <nav aria-label="Main navigation" className="site-nav">
          <Link href="/" aria-current={pathname === "/" ? "page" : undefined}>
            Playground
          </Link>
          <span className="upcoming">
            Sandbox <small>Soon</small>
          </span>
          <Link
            href="/benchmark"
            aria-current={pathname === "/benchmark" ? "page" : undefined}
          >
            Benchmark
          </Link>
          <Link
            href="/docs"
            aria-current={pathname === "/docs" ? "page" : undefined}
          >
            Docs
          </Link>
        </nav>
        <div className="header-actions">
          <a
            className="github-link"
            href="https://github.com/StarDust130/pinocchio"
          >
            GitHub <ArrowUpRight size={14} aria-hidden="true" />
          </a>
          <button
            type="button"
            className="icon-button theme-button"
            onClick={changeTheme}
            aria-label="Switch color theme"
          >
            <Moon className="theme-moon" size={18} aria-hidden="true" />
            <Sun className="theme-sun" size={18} aria-hidden="true" />
          </button>
        </div>
      </div>
    </header>
  );
}
