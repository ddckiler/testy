import { hotspotConfig } from "@/server/actions/network";
import { DEFAULT_GRADE_TABLE } from "@/lib/scoring/grade12";
import { answerSeconds, approx, bankMinutes, classMinutes } from "@/lib/system/estimate";
import { automaticCopies } from "@/server/automatic-backup";
import { requireTeacher } from "@/server/auth";
import { getDb } from "@/server/db";
import { hotspotState, hotspotSupported } from "@/server/hotspot";
import { wifiQr } from "@/server/network";
import { dataDir } from "@/server/paths";
import { gradeTableOf } from "@/server/sessions";
import { APP_VERSION } from "@/server/support";
import { lastSystemCheck } from "@/server/system-check";

import { AutomaticCopyForms } from "./automatic-copy-forms";
import { NewYearForm, RestoreForm, SystemCheckForm, WifiForm } from "./data-forms";
import { GradeTableForm } from "./grade-table-form";
import { ImportMaterialsForm } from "./import-materials-form";

/** Чи відповідає модель на цьому ноутбуці (лише 127.0.0.1, без інтернету). */
async function modelAlive(): Promise<boolean> {
  try {
    return (await fetch(`${process.env.TESTY_LLM_URL ?? "http://127.0.0.1:47801"}/health`, { signal: AbortSignal.timeout(800) })).ok;
  } catch {
    return false;
  }
}

function Section({ title, children, className }: { title: string; children: React.ReactNode; className?: string }) {
  return (
    <section className={"flex min-w-0 flex-col gap-3 rounded-[14px] border-[1.5px] border-khaki bg-paper/95 p-5 " + (className ?? "")}>
      <h2 className="display text-[22px] text-olive-dk">{title}</h2>
      {children}
    </section>
  );
}

export default async function SettingsPage() {
  await requireTeacher();
  const db = await getDb();
  const saved = await db.setting.findUnique({ where: { key: "grade_table" } });
  const wifi = JSON.parse((await db.setting.findUnique({ where: { key: "wifi" } }))?.value ?? "{}") as { ssid?: string; password?: string };
  const table = saved ? gradeTableOf(saved.value) : DEFAULT_GRADE_TABLE;
  const canHotspot = hotspotSupported();
  const hs = canHotspot ? await hotspotConfig() : null;
  const state = hotspotState();
  const [alive, qr] = await Promise.all([modelAlive(), wifi.ssid ? wifiQr(wifi.ssid, wifi.password ?? "") : null]);
  const check = lastSystemCheck();
  const copies = await automaticCopies();
  return (
    <div className="flex flex-col gap-5">
      <h1 className="display text-[32px] leading-none break-words text-olive-dk sm:text-[40px]">Налаштування</h1>
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section title="Шкала оцінок">
          <p className="text-sm text-[#3E4232]">Нижня межа у відсотках для кожної оцінки. Оцінку 1 отримує кожен, хто здав тест. {saved ? "Зараз — ваша таблиця." : "Зараз — рівні смуги по 8⅓%."}</p>
          <GradeTableForm key={table.join(",")} table={table.map((v) => Math.round(v * 100) / 100)} custom={!!saved} />
        </Section>
        <Section title="Wi-Fi класу · роутер">
          <div className="flex flex-wrap items-start gap-4">
            <div className="min-w-0 flex-[1_1_220px]">
              <p className="mb-3 text-sm text-[#3E4232]">Для всього класу — свій роутер. Впишіть його назву й пароль: на уроці з’явиться QR, що сам під’єднує телефон до мережі.</p>
              <WifiForm ssid={wifi.ssid ?? ""} password={wifi.password ?? ""} />
            </div>
            {qr && <div aria-label="QR для входу в Wi-Fi" role="img" className="w-32 flex-none rounded-lg border border-[#DCD1B2] bg-white p-2" dangerouslySetInnerHTML={{ __html: qr }} />}
          </div>
        </Section>
        <Section title="Wi-Fi з ноутбука">
          {canHotspot && hs ? (
            <>
              <p className="text-sm text-[#3E4232]">Для малої групи (до 8 телефонів) ноутбук роздає Wi-Fi сам — кнопкою на екрані уроку. Інтернет для цього не потрібен.</p>
              <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 font-mono text-sm">
                <dt className="text-muted">МЕРЕЖА</dt>
                <dd className="font-semibold">{hs.ssid}</dd>
                <dt className="text-muted">ПАРОЛЬ</dt>
                <dd className="font-semibold">{hs.password}</dd>
                <dt className="text-muted">ЗАРАЗ</dt>
                <dd>{state.status === "on" ? "роздає" : state.status === "starting" ? "вмикається" : "вимкнено"}</dd>
              </dl>
            </>
          ) : (
            <p className="text-sm text-[#3E4232]">Роздати Wi-Fi кнопкою програма вміє на Windows. На цьому комп’ютері під’єднайте його й телефони до одного Wi-Fi.</p>
          )}
        </Section>
        <Section title="ШІ">
          <div className="flex items-center gap-3">
            <span className={"h-2.5 w-2.5 rounded-full " + (alive ? "bg-ok" : "bg-stamp")} />
            <span>
              <b>Gemma 4 E4B</b> · {alive ? "працює на цьому ноутбуці" : "зараз не відповідає — перезапустіть програму"}
            </span>
          </div>
          <p className="text-sm text-[#3E4232]">Без інтернету. Учнівські відповіді нікуди не передаються.</p>
        </Section>
        <Section title="Оцінка системи">
          {check ? (
            <>
              <p className="text-sm text-[#3E4232]">Скільки приблизно триває робота ШІ на цьому комп’ютері.</p>
              <dl className="grid grid-cols-[1fr_auto] items-baseline gap-x-4 gap-y-1.5 text-sm" data-testid="system-estimates">
                {(
                  [
                    ["Скласти тест: 10 питань з варіантами й 1 письмове", approx(bankMinutes(check, 10, 1))],
                    ["Скласти тест: 20 питань і 2 письмові", approx(bankMinutes(check, 20, 2))],
                    ["Перевірити одну письмову відповідь", approx(answerSeconds(check) / 60)],
                    ["Письмові всього класу: 30 учнів по одній", approx(classMinutes(check, 30, 1))],
                  ] as const
                ).map(([what, time]) => (
                  <div key={what} className="contents">
                    <dt className="border-b border-dashed border-line pb-1.5">{what}</dt>
                    <dd className="border-b border-dashed border-line pb-1.5 text-right font-mono font-semibold whitespace-nowrap">{time}</dd>
                  </div>
                ))}
              </dl>
              <p className="font-mono text-[11px] text-muted2">
                ШІ: {check.tokensPerSec} токенів/с · {check.backend} · {check.cpu} × {check.cores} · {check.ramGb} ГБ · перевірено {new Date(check.at).toLocaleDateString("uk-UA")}
              </p>
            </>
          ) : (
            <p className="text-sm text-[#3E4232]">Ще не перевіряли. Програма перевірить сама, щойно ШІ звільниться, — або натисніть кнопку (до хвилини).</p>
          )}
          <SystemCheckForm again={!!check} />
        </Section>
        <Section title="Автоматичні резервні копії">
          <p className="text-sm text-[#3E4232]">Щодня, коли програма відкрита, зберігаються база й оригінали презентацій. Залишаються сім останніх копій; давніші автоматичні копії прибираються після успішного запису нової.</p>
          {copies[0] && <p className="text-sm">Остання копія: {new Date(copies[0].at).toLocaleString("uk-UA")}</p>}
          <p className="text-sm text-muted">Копії на цьому комп’ютері допомагають після випадкового видалення. Для захисту від поломки диска також зберігайте матеріали й копію даних на флешку.</p>
          <AutomaticCopyForms copies={copies} />
        </Section>
        <Section title="Копія даних">
          <p className="text-sm text-[#3E4232]">Класи, тести й оцінки — одним файлом. Зберігайте на флешку раз на тиждень: з неї програма відновиться на цьому чи новому комп’ютері.</p>
          <a href="/settings/backup" className="inline-flex min-h-11 w-fit items-center rounded-lg bg-olive px-4 font-mono text-[13px] font-semibold tracking-[0.1em] text-[#F2ECD9] hover:bg-olive-dk">
            ЗРОБИТИ КОПІЮ
          </a>
          <RestoreForm />
          <p className="font-mono text-[11px] break-all text-muted2">Дані програми: {dataDir()}</p>
        </Section>
        <Section title="З іншого комп’ютера">
          <ImportMaterialsForm />
        </Section>
        <Section title="Допомога">
          <p className="text-sm text-[#3E4232]">
            Якщо щось пішло не так — збережіть журнали й надішліть тому, хто допомагає з програмою. У них лише робота програми, без учнів, оцінок і PIN-ів.
          </p>
          <a href="/settings/logs" className="inline-flex min-h-11 w-fit items-center rounded-lg border-[1.5px] border-khaki px-4 font-mono text-[13px] font-semibold tracking-[0.1em] text-olive-dk hover:bg-sand">
            ЗБЕРЕГТИ ЖУРНАЛИ
          </a>
          <p className="font-mono text-[11px] text-muted2">Версія програми: {APP_VERSION}</p>
        </Section>
        <Section title="Новий навчальний рік" className="border-stamp/40">
          <NewYearForm />
        </Section>
      </div>
    </div>
  );
}
