import Link from "next/link";

import { icons } from "@/components/icons";
import { Briefing, NavLink } from "@/components/nav";
import { BRAND, BRAND_TAGLINE } from "@/lib/brand";
import { logout } from "@/server/actions/auth";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";

export default async function MainLayout({ children }: { children: React.ReactNode }) {
  const teacher = await requireTeacher();
  const open = await (await getDb()).session.findFirst({ where: { status: "open", test: { teacherId: teacher.id } }, orderBy: { openedAt: "desc" } });
  return (
    <div className="flex min-h-screen flex-col items-stretch lg:flex-row print:block">
      <nav
        aria-label="Розділи програми"
        className="grid w-full flex-none grid-cols-2 gap-1 bg-olive-dk px-4 py-4 font-mono text-[13px] tracking-[0.1em] text-[#E3DCC4] lg:flex lg:max-w-[250px] lg:flex-[1_1_220px] lg:flex-col lg:py-6 print:hidden"
        style={{ backgroundImage: "repeating-linear-gradient(135deg, rgba(255,255,255,0.025) 0 2px, transparent 2px 6px)" }}
      >
        <div className="col-span-2 px-2.5 pb-3 lg:pb-6">
          <div className="font-display text-[26px] tracking-[0.04em] text-sand">{BRAND}</div>
          <div className="text-[10px] tracking-[0.16em] text-moss">{BRAND_TAGLINE.toUpperCase()}</div>
        </div>
        <NavLink href="/" icon={icons.home}>
          ГОЛОВНА
        </NavLink>
        <NavLink href="/classes" icon={icons.classes}>
          КЛАСИ
        </NavLink>
        <NavLink href="/presentations" icon={icons.presentations}>
          ПРЕЗЕНТАЦІЇ
        </NavLink>
        <NavLink href="/tests" icon={icons.tests}>
          ТЕСТИ
        </NavLink>
        <NavLink href="/settings" icon={icons.settings}>
          НАЛАШТУВАННЯ
        </NavLink>
        {open && (
          <Link href={`/sessions/${open.id}`} className="mt-3 flex items-center gap-3 rounded-lg bg-signal px-3 py-[11px] font-semibold text-ink">
            <span className="relative flex h-2.5 w-2.5">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-stamp opacity-60" />
              <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-stamp" />
            </span>
            ІДЕ УРОК
          </Link>
        )}
        <div className="hidden min-h-6 flex-grow lg:block" />
        <Briefing />
        <form action={logout}>
          <button className="mt-1 w-full rounded-lg px-3 py-2 text-left text-[12px] text-moss hover:bg-white/5">ВИЙТИ</button>
        </form>
      </nav>
      <main className="min-w-0 flex-1 px-4 pt-6 pb-12 sm:px-6 lg:px-10 lg:pt-8 print:p-0">{children}</main>
    </div>
  );
}
