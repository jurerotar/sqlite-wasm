import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';

type LoaderPlugin = {
  name: string;
  enforce: 'pre';
  transform(source: string, id: string): string | undefined;
};

// Apply customizations to the module passed to the bundler. Keep the upstream
// npm bundle in src/bin available as-is for comparison and regeneration.
export function sqliteWasmLoader(): LoaderPlugin {
  return {
    name: 'sqlite-wasm-loader',
    enforce: 'pre',
    transform(source, id) {
      const filename = id.split('?')[0].replaceAll('\\', '/');
      if (!/\/src\/bin\/sqlite3(?:-bundler-friendly|-node)?\.mjs$/.test(filename)) return;

      const standalone = filename.endsWith('/sqlite3.mjs');
      const node = filename.endsWith('/sqlite3-node.mjs');
      const replaceOnce = (old: string | RegExp, replacement = '') => {
        if (source.split(old).length !== 2) {
          throw new Error(`Expected one matching loader snippet in ${filename}: ${old}`);
        }
        source = source.replace(old, replacement);
      };

      replaceOnce(
        /      memory: \('undefined'!==typeof wasmMemory\)\n[\s\S]*?EmscriptenModule\['asm'\]\/\* emscripten <=3\.1\.43 \*\/\)/g,
        '      memory: wasmMemory,\n      exports: wasmExports',
      );
      replaceOnce(
        /    \/\*\n      It is literally impossible to reliably get the name of _this_ script\n[\s\S]*?\n    \*\/\n    ,wasmFilename: [^\n]+\n/g,
      );
      replaceOnce('    sIMS.emscriptenInstantiateWasm = args[0]?.instantiateWasm;\n');

      const scriptDirectory =
        "    let scriptDirectory = '';\n" +
        "    scriptDirectory = new URL('.', import.meta.url).href;";
      if (standalone) {
        // Reuse the Clang loader for both default and caller-provided instantiation.
        replaceOnce(
          /\n  \/\*\*\n     Override Module\.instantiateWasm\(\)\.\n[\s\S]*?\n  \}\.bind\(sIMS\);\n/g,
          '\n',
        );
        // Keep the trailing slash when Vite processes new URL expressions.
        replaceOnce(
          scriptDirectory,
          "    const moduleUrl = import.meta.url;\n    const scriptDirectory = new URL('.', moduleUrl).href;",
        );
        // Pre-JS consumes this state on each call, including repeated initialization.
        replaceOnce('  globalThis.sqlite3InitModuleState = sIMS;\n');
        const init = '    return originalInit(...args).then((EmscriptenModule)=>{';
        replaceOnce(init, `    globalThis.sqlite3InitModuleState = sIMS;\n${init}`);
      } else {
        replaceOnce(
          `    /* The directory, with trailing '/', from which to load sqlite3.wasm\n` +
            '       if neither Module.locateFile() nor Module.instantiateWasm() is\n' +
            `       set. */\n${scriptDirectory}\n`,
        );
        replaceOnce(
          "      const locate = (path)=>Module['locateFile']\n" +
            "            ? Module['locateFile'](path, scriptDirectory)\n" +
            '            : scriptDirectory + path;\n',
        );
        replaceOnce('    sIMS.emscriptenLocateFile = args[0]?.locateFile;\n');
      }

      if (!node) {
        replaceOnce(
          "const wfetch = ()=>fetch(uri, {credentials: 'same-origin'});",
          'const wfetch = sqlite3WasmFetch(uri);',
        );
        const directory = dirname(filename);
        const helper = readFileSync(resolve(directory, '../../scripts/wasm-cos.js'), 'utf8');
        const digest = createHash('sha256')
          .update(readFileSync(resolve(directory, 'sqlite3.wasm')))
          .digest('hex');
        source += `\n${helper.replace('__WASM_SHA256__', digest)}`;
      }

      return source;
    },
  };
}
