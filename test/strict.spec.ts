import ts from "typescript";
import { expect, it } from "vitest";

const ROOT = decodeURIComponent(new URL("..", import.meta.url).pathname);

/*
 * The type checking options of a `nf new` project, with and without `--strict` (the `<%= … %>`
 * of cli `libs/schematics/src/libs/project/files/ts/tsconfig.json`, and of the workspace one).
 * The packages ship their `.ts` sources, which `skipLibCheck` doesn't cover: a project compiles
 * them with its own options.
 */
const projectOptions = (strict: boolean): ts.CompilerOptions => ({
  allowUnreachableCode: !strict,
  allowUnusedLabels: !strict,
  esModuleInterop: true,
  exactOptionalPropertyTypes: strict,
  noFallthroughCasesInSwitch: strict,
  noImplicitOverride: strict,
  noImplicitReturns: strict,
  noPropertyAccessFromIndexSignature: !strict,
  noUncheckedIndexedAccess: strict,
  noUnusedLocals: strict,
  noUnusedParameters: strict,
  strict,
});

it.each([true, false])(
  "the packages compile with the options of a project made with strict %s",
  (strict) => {
    const file = `${ROOT}tsconfig.json`;
    const { config } = ts.readConfigFile(file, ts.sys.readFile);
    const { options, fileNames } = ts.parseJsonConfigFileContent(config, ts.sys, ROOT);
    expect(fileNames.length).toBeGreaterThan(0);
    const program = ts.createProgram(fileNames, {
      ...options,
      ...projectOptions(strict),
      noEmit: true,
    });
    const errors = ts.formatDiagnostics(ts.getPreEmitDiagnostics(program), {
      getCanonicalFileName: (name) => name,
      getCurrentDirectory: () => ROOT,
      getNewLine: () => "\n",
    });
    expect(errors).toBe("");
  },
  60_000,
);
