# Third-party material

The code in this repository is MIT-licensed (see `LICENSE`). These bundled files keep their own licenses:

| What | Where | License |
|---|---|---|
| Ukrainian Hunspell dictionary from [dict_uk](https://github.com/brown-uk/dict_uk) 6.8.6, unmodified | `src/dict/uk_UA.*` | MPL 1.1 (`src/dict/MPL-1.1.txt`) |
| IBM Plex Mono, IBM Plex Sans | `src/fonts/plex-*.woff2` | OFL 1.1 (`src/fonts/OFL-IBM-Plex.txt`) |
| Rubik Dirt | `src/fonts/rubik-dirt.woff2` | OFL 1.1 (`src/fonts/OFL-Rubik-Dirt.txt`) |

Not included in the repository, downloaded separately:

- The language model, [Gemma 4 E4B](https://huggingface.co/google/gemma-4-E4B-it-qat-q4_0-gguf). See its model page for terms.
- [llama.cpp](https://github.com/ggml-org/llama.cpp) and Node.js, fetched by `scripts/fetch-win-vendor.mjs`.
- npm packages, each under the license listed in `package-lock.json`.
