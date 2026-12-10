import ts from "typescript";
import { describe, expect, it } from "vitest";

/*
 * What `nf publish` packs (the cli's `publishIgnore`): the manifest, what its `contents` name (a
 * folder when the path ends with `/` or is a folder), and the root README, LICENSE and CHANGELOG.
 * A project gets nothing else, so every import of a packed file must resolve to a packed file of
 * its package or of a registry package it depends on.
 * shortcut: the secret files `publishIgnore` drops are not modelled, the packages have none.
 */

const PACKAGES = decodeURIComponent(new URL("../packages/", import.meta.url).pathname);
const MANIFEST = "nanoforge.manifest.json";
const ROOT_FILES = /^(readme|license|licence|changelog)(\..*)?$/i;
const CODE = /\.(ts|js|mjs)$/;

interface Manifest {
  dependencies?: Record<string, string>;
  contents?: { kind: string; path: string }[];
}

const names = ts.sys
  .getDirectories(PACKAGES)
  .filter((name) => ts.sys.fileExists(`${PACKAGES}${name}/${MANIFEST}`));

const read = (name: string, path: string) => ts.sys.readFile(`${PACKAGES}${name}/${path}`) ?? "";
const isFile = (name: string, path: string) => ts.sys.fileExists(`${PACKAGES}${name}/${path}`);
const isFolder = (name: string, path: string) =>
  ts.sys.directoryExists(`${PACKAGES}${name}/${path}`);

const manifestOf = (name: string): Manifest => JSON.parse(read(name, MANIFEST)) as Manifest;

/** Every file of a package, from its root. */
const filesOf = (name: string): string[] =>
  ts.sys
    .readDirectory(`${PACKAGES}${name}`)
    .map((path) => path.slice(`${PACKAGES}${name}/`.length));

const contentPaths = (name: string): string[] =>
  (manifestOf(name).contents ?? []).map(({ path }) => path.replace(/^\.\//, ""));

const packedFiles = (name: string): Set<string> => {
  const named = contentPaths(name).map((path) =>
    !path.endsWith("/") && isFolder(name, path) ? `${path}/` : path,
  );
  return new Set(
    filesOf(name).filter(
      (file) =>
        file === MANIFEST ||
        (!file.includes("/") && ROOT_FILES.test(file)) ||
        named.some((path) => (path.endsWith("/") ? file.startsWith(path) : file === path)),
    ),
  );
};

const packed = new Map(names.map((name) => [name, packedFiles(name)]));

/**
 * The package and file an import points to: no `name` for a relative path out of its package,
 * undefined for an engine or npm lib.
 */
const target = (name: string, from: string, specifier: string) => {
  if (specifier.startsWith(".")) {
    const [, to = "", ...path] = new URL(specifier, `file:///${name}/${from}`).pathname.split("/");
    return { name: to === name ? to : undefined, path: path.join("/") };
  }
  const [scope, other, ...path] = specifier.split("/");
  return scope === "@nanoforge" && other ? { name: other, path: path.join("/") } : undefined;
};

const importProblems = (name: string): string[] => {
  const dependencies = Object.keys(manifestOf(name).dependencies ?? {});
  return [...packed.get(name)!]
    .filter((file) => CODE.test(file))
    .flatMap((file) =>
      ts
        .preProcessFile(read(name, file), true, true)
        .importedFiles.map(({ fileName }) => fileName)
        .flatMap((specifier) => {
          const where = `${name}/${file} imports "${specifier}"`;
          const to = target(name, file, specifier);
          if (!to) return [];
          if (!to.name) return [`${where}: outside its package`];
          if (to.name !== name && !dependencies.includes(`@nanoforge/${to.name}`))
            return [`${where}: @nanoforge/${to.name} is not in its manifest's dependencies`];
          const found = [`${to.path}.ts`, `${to.path}/index.ts`, to.path].find((path) =>
            isFile(to.name!, path),
          );
          if (!found) return [`${where}: no such file in ${to.name}`];
          return packed.get(to.name)?.has(found)
            ? []
            : [`${where}: ${found} is not packed, list it in packages/${to.name}/${MANIFEST}`];
        }),
    );
};

describe("published packages", () => {
  it("finds the packages", () => {
    expect(names.length).toBeGreaterThan(0);
  });

  it.each(names)("%s: every contents path is in the package", (name) => {
    expect(
      contentPaths(name).filter((path) => !isFile(name, path) && !isFolder(name, path)),
    ).toEqual([]);
  });

  it.each(names)("%s: every import of a packed file is packed", (name) => {
    expect(importProblems(name)).toEqual([]);
  });
});
