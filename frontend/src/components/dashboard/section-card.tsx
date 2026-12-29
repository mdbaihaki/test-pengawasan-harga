import { ReactNode } from 'react';
import { cn } from '@/lib/utils';

interface SectionCardProps {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
}

/** White rounded card with a title row; the building block of every panel. */
export function SectionCard({ title, subtitle, action, children, className, bodyClassName }: SectionCardProps) {
  return (
    <section className={cn('flex min-w-0 flex-col rounded-2xl border border-slate-100 bg-white shadow-sm', className)}>
      <header className="flex items-start justify-between gap-3 px-5 pb-3 pt-4">
        <div className="min-w-0">
          <h2 className="truncate text-base font-semibold text-slate-800">{title}</h2>
          {subtitle && <p className="mt-0.5 truncate text-xs text-slate-500">{subtitle}</p>}
        </div>
        {action && <div className="shrink-0">{action}</div>}
      </header>
      <div className={cn('min-h-0 flex-1 px-5 pb-5', bodyClassName)}>{children}</div>
    </section>
  );
}

/** Shared empty / loading / error placeholder for panels. */
export function PanelMessage({ children, tone = 'muted' }: { children: ReactNode; tone?: 'muted' | 'error' }) {
  return (
    <div
      className={cn(
        'flex h-full min-h-[10rem] items-center justify-center text-center text-sm',
        tone === 'error' ? 'text-rose-600' : 'text-slate-400'
      )}
    >
      {children}
    </div>
  );
}
