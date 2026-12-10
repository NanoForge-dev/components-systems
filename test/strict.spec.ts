import ts from "typescript";
import { expect, it } from "vitest";

const ROOT = decodeURIComponent(new URL("..", import.meta.url).pathname);

/*
 * The type checking options of a `nf new --strict` project (cli
 * `libs/schematics/src/libs/project/files/ts/tsconfig.json`). The packages ship their `.ts`
 * sources, which `skipLibCheck` doesn't cover: a project compiles them with its own options.
 */
const STRICT: ts.CompilerOptions = {
  allowUnreachableCode: false,
  allowUnusedLabels: false,
  esModuleInterop: true,
  exactOptionalPropertyTypes: true,
  noFallthroughCasesInSwitch: true,
  noImplicitOverride: true,
  noImplicitReturns: true,
  noPropertyAccessFromIndexSignature: false,
  noUncheckedIndexedAccess: true,
  noUnusedLocals: true,
  noUnusedParameters: true,
  strict: true,
};

it("the packages compile with the options of a strict project", () => {
  const file = `${ROOT}tsconfig.json`;
  const { config } = ts.readConfigFile(file, ts.sys.readFile);
  const { options, fileNames } = ts.parseJsonConfigFileContent(config, ts.sys, ROOT);
  expect(fileNames.length).toBeGreaterThan(0);
  const program = ts.createProgram(fileNames, { ...options, ...STRICT, noEmit: true });
  const errors = ts.formatDiagnostics(ts.getPreEmitDiagnostics(program), {
    getCanonicalFileName: (name) => name,
    getCurrentDirectory: () => ROOT,
    getNewLine: () => "\n",
  });
  expect(errors).toBe("");
}, 60_000);
