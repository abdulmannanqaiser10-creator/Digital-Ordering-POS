"use client";

import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/components/ThemeProvider";

export function ThemeToggle({ className = "" }: { className?: string }) {
  const { theme, toggleTheme, ready } = useTheme();

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      title={theme === "dark" ? "Light mode" : "Dark mode"}
      className={`inline-flex h-10 w-10 min-h-10 min-w-10 items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--glass-bg)] text-[var(--text-muted)] shadow-[var(--shadow)] backdrop-blur-md transition duration-200 hover:border-[var(--gold)]/45 hover:text-[var(--gold-dim)] disabled:opacity-50 ${className}`}
      disabled={!ready}
    >
      {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}
