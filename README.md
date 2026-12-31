# Testy

[![CI](https://github.com/ddckiler/testy/actions/workflows/ci.yml/badge.svg)](https://github.com/ddckiler/testy/actions/workflows/ci.yml)

Offline AI quizzes from any presentation, for classrooms without internet.

A teacher drops in a presentation. A language model running on the teacher's own laptop writes a question bank from it. Pupils join over the classroom Wi-Fi from their phones, each gets a different variant, and the grades are ready when the lesson ends. No cloud, no accounts and no network requests while it runs.

The interface, the prompts and the spelling checks are in Ukrainian. In the app the program is called «Ухилес27».

| Question bank | Lesson radar | Pupil's phone |
|---|---|---|
| ![Question bank](docs/instrukciya/05-bank.jpg) | ![Lesson](docs/instrukciya/10-urok.jpg) | ![Pupil question](docs/instrukciya/09-uchen-pytannia.jpg) |

## What it does

- Reads PPTX, PPT, ODP, PDF, DOCX, DOC, ODT, TXT and photos of a page (OCR).
- Writes multiple-choice and written questions, each tied to a quote from the slides, and checks its own drafts. Spelling is checked offline with [pravopys](https://github.com/ddckiler/pravopys).
- Gives every pupil a different variant and keeps near-duplicate questions out of the same one.
- Grades written answers against criteria. A point needs a supporting quote from the pupil's answer, and the teacher can override any grade.
- Exports grades to Excel and moves question banks between computers.

## Limits

**The teacher should review every question bank.** In our own blind checks, about 60% of generated school questions were usable without edits. The rest mostly had language mistakes or an ambiguous wrong option.

The Windows build targets a laptop with 16 GB of RAM and a GPU with 8 GB. It falls back to the CPU, which is slower.

## Install on Windows

1. Download `Testy-Setup-0.2.9.exe` from [Releases](https://github.com/ddckiler/testy/releases/latest).
2. Download the AI model, [`gemma-4-E4B_q4_0-it.gguf`](https://huggingface.co/google/gemma-4-E4B-it-qat-q4_0-gguf/resolve/main/gemma-4-E4B_q4_0-it.gguf) (5 GB).
3. Run the installer. It is not code-signed, so Windows shows a warning: choose "More info", then "Run anyway".
4. On first start, point the app to the model file. It copies the file once, and after that no internet is needed.

## Run from source

You need Node.js 22.12+, [llama.cpp](https://github.com/ggml-org/llama.cpp) (`brew install llama.cpp`) and the 5 GB model file `gemma-4-E4B_q4_0-it.gguf` from [Hugging Face](https://huggingface.co/google/gemma-4-E4B-it-qat-q4_0-gguf), placed in `~/.cache/testy/models` (or set `TESTY_MODEL`).

```bash
npm install
npm run dev
```

The teacher's app opens at http://127.0.0.1:47800, and pupils use port 8080 on the same machine.

To look around without the model, use the demo data and recorded AI answers:

```bash
TESTY_DATA_DIR=data-demo npx tsx scripts/demo.ts
TESTY_DATA_DIR=data-demo TESTY_LLM=replay npm run dev
```

## How it is built

| Process | What it is | Listens on |
|---|---|---|
| `teacher` | Next.js, the teacher's screens | 127.0.0.1:47800 |
| `pupil` | Hono + Preact, the pupil's page | 0.0.0.0:8080 |
| `worker` | parsing, question writing, grading | nothing |
| `llm` | llama-server | 127.0.0.1:47801 |

Data lives in SQLite. The Windows app wraps these processes in Electron. Build it with `scripts/fetch-win-vendor.mjs`, then `scripts/build-desktop.mjs --platform win32`, then `scripts/package-win.mjs`.

## Privacy

The app stores a pupil's name, class, PIN, answers and grades, only on the teacher's laptop. PINs are stored in readable form because the teacher needs to look them up. The pupil page uses plain HTTP on the local network, so run it on a network you trust.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). The teacher's guide, in Ukrainian, is in [docs/instrukciya-vchytelia.md](docs/instrukciya-vchytelia.md).

## Who makes it

Made by Dmytro Dovhyi at [akula&Co](https://akulaco.com.ua). The program's page in Ukrainian: [akulaco.com.ua/testy](https://akulaco.com.ua/testy).

## License

[MIT](LICENSE). The bundled fonts and the spelling dictionary have their own licenses, listed in [THIRD_PARTY.md](THIRD_PARTY.md).
