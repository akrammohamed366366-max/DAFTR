const Module = require('node:module');
const esbuild = require('esbuild');

const originalLoad = Module._load;

Module._load = function patchedLoad(request, parent, isMain) {
  const mod = originalLoad.apply(this, arguments);
  if (
    parent &&
    typeof parent.filename === 'string' &&
    parent.filename.includes('@capacitor') &&
    parent.filename.includes('cli') &&
    (request === 'typescript' ||
      request.includes('node_modules/typescript') ||
      request.includes('node_modules\\typescript')) &&
    (!mod || !mod.ModuleKind || typeof mod.transpileModule !== 'function')
  ) {
    return {
      ModuleKind: { CommonJS: 1 },
      ModuleResolutionKind: { NodeJs: 2 },
      ScriptTarget: { ES2017: 4 },
      transpileModule(sourceText) {
        const result = esbuild.transformSync(sourceText, {
          loader: 'ts',
          format: 'cjs',
          target: 'es2017',
        });
        return { outputText: result.code, diagnostics: [] };
      },
    };
  }
  return mod;
};
