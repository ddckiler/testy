"use client";

import { useEffect } from "react";

declare global {
  interface Window {
    testy?: { signal?: (title: string, body: string) => void };
  }
}

/**
 * Сигнал Windows, коли питання складено: поки ШІ працює, позначаємо тест у вкладці,
 * а коли сторінка вперше показує готовий банк — просимо оболонку блимнути значком і показати
 * сповіщення. Оболонка мовчить, якщо вікно й так перед очима; у браузері (розробка) — нічого.
 */
export function ReadySignal({ id, title, busy, failed = false }: { id: string; title: string; busy: boolean; failed?: boolean }) {
  useEffect(() => {
    const key = `testy:generating:${id}`;
    try {
      if (busy) return void sessionStorage.setItem(key, "1");
      if (!sessionStorage.getItem(key)) return;
      sessionStorage.removeItem(key);
    } catch {
      return;
    }
    window.testy?.signal?.(failed ? "Питання не склалися" : "Питання складено", `«${title}»: ${failed ? "відкрийте тест, там пояснення" : "можна переглянути банк і починати урок"}.`);
  }, [id, title, busy, failed]);
  return null;
}
