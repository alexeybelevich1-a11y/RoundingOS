# Vendored libraries

Copied as is from the published npm package. Nothing here is loaded from a CDN.
To update one: download the new package, replace the files, update this table, add the
file to `APP_FILES` in `sw.js` if its name changed, and bump `CACHE_VERSION`.

| Library | Version | Files | Source | License | SHA-256 of the main file |
|---|---|---|---|---|---|
| BIP-39 English word list | bips master (list unchanged since 2013) | `bip39/english.js` | `bitcoin/bips` `bip-0039/english.txt`, wrapped as a JS array | not stated in BIP-39 (a word list, no code) | `english.txt`: `2f5eed53a4727b4bf8880d8f3f199efc90e58503646d9ff8eff3a2ed3b24dbda` |
| Dexie.js | 4.4.7 | `dexie/dexie.min.js`, `dexie/LICENSE`, `dexie/NOTICE` | npm `dexie@4.4.7`, `dist/dexie.min.js` | Apache-2.0 | `cb8f25adfa9df62e466ab2ce0c1d7c06cfc0dd2651256b2b022ccd923bfc9a1a` |
| transformers.js v4 (language model test page only) | 4.3.2 | `transformers-v4/transformers.min.js`, `transformers-v4/ort-wasm-simd-threaded.asyncify.mjs`, `transformers-v4/ort-wasm-simd-threaded.asyncify.wasm`, `transformers-v4/LICENSE` | npm `@huggingface/transformers@4.3.2`, `dist/transformers.min.js`; the runtime files from npm `onnxruntime-web@1.31.0-dev.20260914-8d85527a0`, `dist/` (the version transformers.js 4.3.2 pins) | Apache-2.0 (transformers.js), MIT (onnxruntime-web) | `8b5a3171f8876bab2b1820a7d65eb87628e3d30bb5ea85b9dd398e76eb34decb` |

The source map that `dexie.min.js` names in its last line is not copied, so DevTools may log a
harmless 404 for `dexie.min.js.map` when it is open.

`transformers-v4/` is used only by `labs/llm-bench.html`, not by the app, and is not in the service worker's install list.
SHA-256: `ort-wasm-simd-threaded.asyncify.wasm` `49871f5a4409519797e127440868a6d1923339d9185907f301a5b2a1d90af082`;
`ort-wasm-simd-threaded.asyncify.mjs` `0966b6105cd936744498aa60df7a22cbd47af3374dbc64a9ab561c08a71e3611`.
GitHub's secret scanning flags `transformers-v4/transformers.min.js` as a "Mistral AI API Key": it matches the class name
`Mistral3ForConditionalGeneration`. It is not a secret, and was marked as a false positive when this folder was added.
