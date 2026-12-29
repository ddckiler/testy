import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");

const BUTTON = {
  primary: "bg-olive text-[#F2ECD9] hover:bg-olive-dk",
  signal: "bg-signal text-ink hover:brightness-95",
  secondary: "border-[1.5px] border-khaki bg-transparent text-olive-dk hover:bg-paper",
  ghost: "text-olive-dk hover:bg-paper",
  danger: "border-[1.5px] border-stamp/60 bg-transparent text-stamp hover:bg-stamp-soft/60",
} as const;
type Variant = keyof typeof BUTTON;
const base =
  "inline-flex items-center justify-center gap-2 rounded-lg px-4 min-h-11 text-sm font-semibold tracking-wide transition-colors disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-signal";

export function Button({ variant = "primary", className, ...props }: ComponentProps<"button"> & { variant?: Variant }) {
  return <button {...props} className={cx(base, BUTTON[variant], className)} />;
}

export function LinkButton({ variant = "primary", className, ...props }: ComponentProps<typeof Link> & { variant?: Variant }) {
  return <Link {...props} className={cx(base, BUTTON[variant], className)} />;
}

export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div {...props} className={cx("rounded-[14px] border-[1.5px] border-khaki bg-paper/95 p-5", className)} />;
}

/** Заголовок екрана: великі літери шрифтом «Rubik Dirt», над ним — дрібний рядок. */
export function Title({ children, sub, kicker, aside }: { children: ReactNode; sub?: ReactNode; kicker?: ReactNode; aside?: ReactNode }) {
  return (
    <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        {kicker && <div className="kicker mb-1">{kicker}</div>}
        <h1 className="display text-[32px] leading-none break-words text-olive-dk sm:text-[40px]">{children}</h1>
        {sub && <p className="mt-2 text-muted">{sub}</p>}
      </div>
      {aside}
    </header>
  );
}

export function Field({ label, hint, htmlFor, children }: { label: string; hint?: ReactNode; htmlFor?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={htmlFor} className="block text-sm font-semibold text-olive-dk">
        {label}
      </label>
      {children}
      {hint && <p className="text-sm text-muted">{hint}</p>}
    </div>
  );
}

const control = "w-full rounded-[10px] border-[1.5px] border-khaki bg-cream px-3 py-2 text-base text-ink outline-none focus:border-olive";
export const Input = (p: ComponentProps<"input">) => <input {...p} className={cx(control, p.className)} />;
export const Textarea = (p: ComponentProps<"textarea">) => <textarea {...p} className={cx(control, p.className)} />;
export const Select = (p: ComponentProps<"select">) => <select {...p} className={cx(control, p.className)} />;

const BADGE = {
  stone: "bg-line/70 text-olive-dk",
  green: "bg-olive text-[#F2ECD9]",
  amber: "bg-signal-soft text-brown",
  red: "bg-stamp-soft text-stamp",
  blue: "bg-olive-dk text-sand",
} as const;
export function Badge({ tone = "stone", children }: { tone?: keyof typeof BADGE; children: ReactNode }) {
  return <span className={cx("inline-flex items-center rounded-md px-2 py-0.5 font-mono text-[11px] font-semibold tracking-[0.1em] uppercase", BADGE[tone])}>{children}</span>;
}

export function ErrorText({ children }: { children?: ReactNode }) {
  return children ? (
    <p role="alert" className="text-sm font-semibold text-stamp">
      {children}
    </p>
  ) : null;
}

export function Empty({ children }: { children: ReactNode }) {
  return <div className="rounded-[14px] border-[1.5px] border-dashed border-khaki-dk p-8 text-center text-muted">{children}</div>;
}

/** Оцінка-печатка: червона рамка, нахил. */
export function Stamp({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <span className={cx("display inline-flex h-10 min-w-11 -rotate-6 items-center justify-center rounded-md border-[2.5px] border-stamp px-1.5 text-2xl text-stamp", className)}>{children}</span>
  );
}
