"use client";

import clsx from "clsx";
import {
  Armchair,
  Building2,
  Droplets,
  PiggyBank,
  Ruler,
  ShieldAlert,
  ShieldCheck,
  SprayCan,
  Wrench,
  type LucideIcon,
} from "lucide-react";
import type { RationaleTag, Reason } from "@/lib/types";

export const TAGS: Record<RationaleTag, { label: string; icon: LucideIcon; cls: string }> = {
  practical: { label: "Practical", icon: Wrench, cls: "bg-sky-50 text-sky-800 ring-sky-200" },
  cost: { label: "Cost", icon: PiggyBank, cls: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
  cleaning: { label: "Easy clean", icon: SprayCan, cls: "bg-cyan-50 text-cyan-800 ring-cyan-200" },
  durability: { label: "Durable", icon: ShieldCheck, cls: "bg-indigo-50 text-indigo-800 ring-indigo-200" },
  climate: { label: "Climate", icon: Droplets, cls: "bg-teal-50 text-teal-800 ring-teal-200" },
  hdb: { label: "HDB rule", icon: Building2, cls: "bg-amber-50 text-amber-900 ring-amber-200" },
  space: { label: "Space", icon: Ruler, cls: "bg-violet-50 text-violet-800 ring-violet-200" },
  comfort: { label: "Comfort", icon: Armchair, cls: "bg-rose-50 text-rose-800 ring-rose-200" },
  safety: { label: "Safety", icon: ShieldAlert, cls: "bg-red-50 text-red-800 ring-red-200" },
};

export function TagChip({ tag, small }: { tag: RationaleTag; small?: boolean }) {
  const t = TAGS[tag] ?? TAGS.practical;
  const Icon = t.icon;
  return (
    <span
      className={clsx(
        "inline-flex shrink-0 items-center gap-1 rounded-full font-medium ring-1 ring-inset",
        small ? "px-1.5 py-0.5 text-[10px]" : "px-2 py-0.5 text-[11px]",
        t.cls,
      )}
    >
      <Icon size={small ? 10 : 11} strokeWidth={2.2} />
      {t.label}
    </span>
  );
}

export function ReasonList({ reasons }: { reasons: Reason[] }) {
  return (
    <ul className="space-y-2.5">
      {reasons.map((r, i) => (
        <li key={i} className="flex flex-col gap-1">
          <TagChip tag={r.tag} small />
          <span className="text-[13px] leading-snug text-stone-700">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

export function Section({
  title,
  action,
  children,
  className,
}: {
  title?: React.ReactNode;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section className={clsx("border-b border-stone-100 px-4 py-4 last:border-b-0", className)}>
      {title && (
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">{title}</h3>
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Button({
  children,
  variant = "secondary",
  size = "md",
  className,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "ghost" | "danger" | "accent";
  size?: "sm" | "md";
}) {
  return (
    <button
      {...props}
      className={clsx(
        "inline-flex items-center justify-center gap-1.5 rounded-lg font-medium transition disabled:cursor-not-allowed disabled:opacity-50",
        size === "sm" ? "h-7 px-2.5 text-xs" : "h-9 px-3.5 text-[13px]",
        variant === "primary" && "bg-stone-900 text-white hover:bg-stone-800",
        variant === "accent" && "bg-teal-700 text-white hover:bg-teal-800",
        variant === "secondary" && "bg-white text-stone-800 ring-1 ring-inset ring-stone-200 hover:bg-stone-50",
        variant === "ghost" && "text-stone-700 hover:bg-stone-100",
        variant === "danger" && "text-red-700 ring-1 ring-inset ring-red-200 hover:bg-red-50",
        className,
      )}
    >
      {children}
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = "md",
  className,
}: {
  value: T;
  options: { value: T; label: React.ReactNode; title?: string }[];
  onChange: (v: T) => void;
  size?: "sm" | "md";
  className?: string; // "w-full" stretches the options evenly
}) {
  const full = className?.includes("w-full");
  return (
    <div className={clsx("inline-flex rounded-lg bg-stone-100 p-0.5", className)}>
      {options.map((o) => (
        <button
          key={o.value}
          title={o.title}
          aria-pressed={value === o.value}
          onClick={() => onChange(o.value)}
          className={clsx(
            "flex items-center justify-center gap-1.5 whitespace-nowrap rounded-md font-medium transition",
            full && "flex-1",
            size === "sm" ? "h-6 px-2 text-[11px]" : full ? "h-7 px-1.5 text-xs" : "h-7 px-2.5 text-xs",
            value === o.value ? "bg-white text-stone-900 shadow-sm" : "text-stone-500 hover:text-stone-800",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Tier({ tier }: { tier: 1 | 2 | 3 }) {
  return (
    <span className="text-[11px] font-semibold tracking-tight" title={["Budget", "Mid-range", "Premium"][tier - 1]}>
      <span className="text-emerald-700">{"$".repeat(tier)}</span>
      <span className="text-stone-300">{"$".repeat(3 - tier)}</span>
    </span>
  );
}

export function NumberField({
  label,
  value,
  onChange,
  suffix = "mm",
  disabled,
}: {
  label: string;
  value: number;
  onChange: (v: number) => void;
  suffix?: string;
  disabled?: boolean;
}) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[11px] font-medium text-stone-500">{label}</span>
      <div className={clsx("flex items-center rounded-lg ring-1 ring-inset ring-stone-200 focus-within:ring-teal-700", disabled && "bg-stone-50")}>
        <input
          type="number"
          disabled={disabled}
          value={Math.round(value)}
          onChange={(e) => {
            const v = parseFloat(e.target.value);
            if (Number.isFinite(v)) onChange(v);
          }}
          className="w-full min-w-0 bg-transparent px-2.5 py-1.5 text-[13px] tabular-nums outline-none disabled:text-stone-400"
        />
        <span className="pr-2.5 text-[11px] text-stone-400">{suffix}</span>
      </div>
    </label>
  );
}

export function Swatch({ color, size = 18, className }: { color: string; size?: number; className?: string }) {
  return (
    <span
      className={clsx("inline-block shrink-0 rounded-full ring-1 ring-inset ring-black/10", className)}
      style={{ background: color, width: size, height: size }}
    />
  );
}

export function Empty({ icon, title, children }: { icon?: React.ReactNode; title: string; children?: React.ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
      {icon && <div className="text-stone-300">{icon}</div>}
      <div className="text-sm font-medium text-stone-700">{title}</div>
      {children && <div className="text-xs leading-relaxed text-stone-500">{children}</div>}
    </div>
  );
}

// Phone layout: a panel that slides up from the bottom, above the tab bar. Tap outside to close.
export function Sheet({ label, onClose, tall, children }: { label: string; onClose: () => void; tall?: boolean; children: React.ReactNode }) {
  return (
    <>
      <div className="fixed inset-x-0 top-0 bottom-14 z-30 bg-stone-900/20" onClick={onClose} aria-hidden />
      <section
        role="dialog"
        aria-label={label}
        className={clsx("fixed inset-x-0 bottom-14 z-40 flex flex-col overflow-hidden rounded-t-2xl bg-white shadow-2xl", tall ? "h-[80dvh]" : "max-h-[72dvh]")}
      >
        <div className="mx-auto mt-1.5 h-1 w-10 shrink-0 rounded-full bg-stone-300" aria-hidden />
        {children}
      </section>
    </>
  );
}
