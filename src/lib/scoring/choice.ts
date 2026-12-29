import type { VariantItem } from "@/lib/variants/build";

/** Чи вибрав учень правильний варіант: позиція p показувала варіант order[p], правильний має номер 0. */
export function isCorrect(item: VariantItem, chosenPosition: number | null | undefined): boolean {
  if (chosenPosition === null || chosenPosition === undefined || !item.order) return false;
  return item.order[chosenPosition] === 0;
}
