'use client';

import { MoonIcon, SunIcon } from '@phosphor-icons/react';
import { useEffect } from 'react';

type Theme = 'light' | 'dark';

export function ThemeToggle() {
  useEffect(() => {
    const storedTheme = window.localStorage.getItem('gameflow-theme') as Theme | null;
    const preferredTheme = window.matchMedia('(prefers-color-scheme: dark)').matches
      ? 'dark'
      : 'light';
    const initialTheme = storedTheme ?? preferredTheme;

    document.documentElement.dataset.theme = initialTheme;
  }, []);

  function toggleTheme() {
    const currentTheme = document.documentElement.dataset.theme;
    const nextTheme = currentTheme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = nextTheme;
    window.localStorage.setItem('gameflow-theme', nextTheme);
  }

  const label = '切换主题';

  return (
    <div className="group relative">
      <button
        aria-label={label}
        className="grid size-9 place-items-center rounded-md border border-border bg-surface text-foreground-muted transition-colors hover:border-border-strong hover:text-foreground active:translate-y-px"
        onClick={toggleTheme}
        type="button"
      >
        <SunIcon aria-hidden="true" className="hidden dark:block" size={18} />
        <MoonIcon aria-hidden="true" className="block dark:hidden" size={18} />
      </button>
      <span
        className="pointer-events-none absolute right-0 top-11 z-20 hidden w-max rounded-md bg-foreground px-2 py-1 text-xs text-background group-hover:block group-focus-within:block"
        role="tooltip"
      >
        {label}
      </span>
    </div>
  );
}
