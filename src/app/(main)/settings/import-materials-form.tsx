"use client";

import { MaterialsImportForm } from "@/components/import-form";
import { importMaterialsFile } from "@/server/actions/materials";

/** Презентація з питаннями з іншого комп’ютера — тут, а не поруч із завантаженням, щоб не плутати два «Вибрати файл». */
export function ImportMaterialsForm() {
  return <MaterialsImportForm action={importMaterialsFile} materials />;
}
