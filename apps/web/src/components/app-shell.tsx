'use client';

import {
  BracketsCurlyIcon,
  GameControllerIcon,
  GearSixIcon,
  HouseIcon,
  ListChecksIcon,
  UploadSimpleIcon,
} from '@phosphor-icons/react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import type { ReactNode } from 'react';

import { ThemeToggle } from '@/components/theme-toggle';

const navigation = [
  { href: '/', label: '项目', icon: HouseIcon },
  { href: '/upload', label: '上传', icon: UploadSimpleIcon },
  { href: '/tasks', label: '任务', icon: ListChecksIcon },
  { href: '/templates', label: '模板', icon: BracketsCurlyIcon },
  { href: '/settings', label: '设置', icon: GearSixIcon },
] as const;

function isCurrentPath(pathname: string, href: string) {
  return href === '/' ? pathname === href : pathname.startsWith(href);
}

function Brand() {
  return (
    <Link
      className="flex h-14 items-center gap-2.5 px-4 font-semibold text-foreground outline-none md:px-5"
      href="/"
    >
      <span className="grid size-8 place-items-center rounded-md bg-accent text-accent-foreground">
        <GameControllerIcon aria-hidden="true" size={19} weight="fill" />
      </span>
      <span className="whitespace-nowrap text-[15px]">GameFlow AI</span>
    </Link>
  );
}

function DesktopNavigation({ pathname }: { pathname: string }) {
  return (
    <nav aria-label="桌面主导航" className="grid gap-1 px-3 py-3">
      {navigation.map(({ href, icon: Icon, label }) => {
        const active = isCurrentPath(pathname, href);

        return (
          <Link
            aria-current={active ? 'page' : undefined}
            className={`flex h-10 items-center gap-3 rounded-md px-3 text-sm font-medium transition-colors active:translate-y-px ${
              active
                ? 'bg-accent-muted text-foreground'
                : 'text-foreground-muted hover:bg-surface-muted hover:text-foreground'
            }`}
            href={href}
            key={href}
          >
            <Icon aria-hidden="true" size={19} weight={active ? 'fill' : 'regular'} />
            <span>{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

function MobileNavigation({ pathname }: { pathname: string }) {
  return (
    <nav
      aria-label="移动端主导航"
      className="relative z-10 grid h-[68px] grid-cols-5 border-t border-border bg-surface px-1 pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      {navigation.map(({ href, icon: Icon, label }) => {
        const active = isCurrentPath(pathname, href);

        return (
          <Link
            aria-current={active ? 'page' : undefined}
            className={`flex min-w-0 flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors active:translate-y-px ${
              active ? 'text-accent' : 'text-foreground-muted'
            }`}
            href={href}
            key={href}
          >
            <Icon aria-hidden="true" size={21} weight={active ? 'fill' : 'regular'} />
            <span className="max-w-full truncate">{label}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const currentLabel =
    navigation.find(({ href }) => isCurrentPath(pathname, href))?.label ?? '工作区';

  return (
    <div className="grid h-[100dvh] grid-rows-[minmax(0,1fr)_68px] overflow-hidden bg-background text-foreground md:h-auto md:min-h-[100dvh] md:grid-cols-[232px_minmax(0,1fr)] md:grid-rows-none md:overflow-visible">
      <aside className="sticky top-0 hidden h-[100dvh] border-r border-border bg-surface md:flex md:flex-col">
        <Brand />
        <DesktopNavigation pathname={pathname} />
      </aside>

      <div className="min-h-0 min-w-0 overflow-y-auto md:overflow-visible">
        <header className="sticky top-0 z-10 flex h-14 items-center justify-between border-b border-border bg-background/95 px-4 backdrop-blur-sm md:px-6 lg:px-8">
          <div className="md:hidden">
            <Brand />
          </div>
          <p className="hidden text-sm font-medium text-foreground-muted md:block">
            {currentLabel}
          </p>
          <ThemeToggle />
        </header>

        <main className="mx-auto w-full max-w-[1600px] p-4 md:p-6 lg:p-8">{children}</main>
      </div>

      <MobileNavigation pathname={pathname} />
    </div>
  );
}
