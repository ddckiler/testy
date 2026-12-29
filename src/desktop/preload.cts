// Місток для сторінок: статуси й «вибрати модель» для сторінки запуску, сигнал «питання складено». Нічого більше сторінкам не дає.
import { contextBridge, ipcRenderer } from "electron";

contextBridge.exposeInMainWorld("testy", {
  onStatus: (cb: (s: string) => void) => ipcRenderer.on("status", (_e, s: string) => cb(s)),
  onNeedModel: (cb: () => void) => ipcRenderer.on("need-model", () => cb()),
  chooseModel: () => ipcRenderer.invoke("choose-model") as Promise<string>,
  signal: (title: string, body: string) => ipcRenderer.send("signal", title, body),
});
