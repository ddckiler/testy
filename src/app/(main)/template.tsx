import { Blocks } from "@/components/blocks";

/** Шаблон перемонтовується на кожному переході між розділами (головна, класи, тести, урок…) — і кожного разу грає перехід блоками. */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <>
      {children}
      <Blocks />
    </>
  );
}
