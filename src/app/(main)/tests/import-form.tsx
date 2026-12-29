"use client";

import { MaterialsImportForm } from "@/components/import-form";
import { importBank } from "@/server/actions/questions";

export function ImportBankForm() {
  return <MaterialsImportForm action={importBank} />;
}
