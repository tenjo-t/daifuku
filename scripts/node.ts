import { copy, emptyDir } from "@std/fs";
import config from "../deno.json" with { type: "json" };

const decoder = new TextDecoder();

const input = { ".": "./js/mod.ts", "./unified": "./js/unified.ts" };

const exports = Object.fromEntries(
  Object.entries(input).map((
    [k, v],
  ) => [k, {
    types: v.replace(".ts", ".d.ts"),
    default: v.replace(".ts", ".js"),
  }]),
);

const packageJson = {
  name: "@tenjot/daifuku",
  version: config.version,
  license: config.license,
  main: exports["."].default,
  types: exports["."].types,
  exports,
  // type: "module",
  files: [
    "js/*.js",
    "js/*.d.ts",
    "wasm/daifuku_bg.wasm",
    "wasm/daifuku.js",
    "wasm/daifuku.d.ts",
    "syntaxes/**/*",
  ],
  dependencies: await collectDeps(input),
};

const tsconfigJson = {
  "include": ["js/**/*"],
  "compilerOptions": {
    module: "node20",
    rewriteRelativeImportExtensions: true,
    declaration: true,
    lib: ["ESNext", "DOM"],
    target: "es2025",
  },
};

await emptyDir("node");

await runCommand("wasm-pack", {
  args: ["build", "-t", "nodejs", "-d", "node/wasm", "--release"],
});

await Promise.all([
  Deno.writeTextFile(
    "node/package.json",
    JSON.stringify(packageJson, null, 2),
  ),
  Deno.writeTextFile(
    "node/tsconfig.json",
    JSON.stringify(tsconfigJson, null, 2),
  ),
  copy("js", "node/js"),
  copy("syntaxes", "node/syntaxes"),
  Deno.copyFile("README.md", "node/README.md"),
  Deno.copyFile("LICENSE", "node/LICENSE"),
]);

const mod = await Deno.readTextFile("node/js/mod.ts");
const index = mod.indexOf("/* for deno and web */");
if (index !== -1) {
  await Deno.writeTextFile("node/js/mod.ts", mod.slice(0, index));
}
await Deno.remove("node/js/highlight.ts");

await runCommand("deno", {
  cwd: "node",
  args: ["run", "-A", "npm:typescript@^7.0.2"],
});

async function runCommand(
  command: string,
  options: Deno.CommandOptions = {},
): Promise<void> {
  options.stdout = "piped";
  options.stderr = "piped";
  const cmd = new Deno.Command(command, options);
  const child = cmd.spawn();
  child.stdout.pipeTo(Deno.stdout.writable, { preventClose: true });
  child.stderr.pipeTo(Deno.stderr.writable, { preventClose: true });
  await child.status;
}

async function denoInfo(root: string): Promise<DenoInfo> {
  const cmd = new Deno.Command("deno", { args: ["info", "--json", root] });
  const output = await cmd.output();
  const txt = decoder.decode(output.stdout);
  return JSON.parse(txt) as DenoInfo;
}

function extractNpmOrJsr(info: DenoInfo): Record<string, string> {
  const modules = Object.fromEntries(info.modules.map((m) => [m.specifier, m]));
  const dependencies: string[] = [];

  let next: string[] = info.roots;
  while (next.length > 0) {
    const deps = next;
    next = [];
    for (const dep of deps) {
      const m = modules[dep];
      if (m.kind !== "esm") continue;
      for (const d of m.dependencies ?? []) {
        const specifier = d.code?.specifier ?? d.type?.specifier as string;
        (d.specifier.startsWith("./") || d.specifier.startsWith("../")
          ? next
          : dependencies).push(specifier);
      }
      if (m.mediaType === "JavaScript" && m.typesDependency) {
        const d = m.typesDependency;
        const specifier = d.dependency.specifier;
        (d.specifier.startsWith("./") || d.specifier.startsWith("../")
          ? next
          : dependencies).push(specifier);
      }
    }
  }

  return Object.fromEntries(dependencies.map((s) => {
    if (s.startsWith("npm:")) {
      const specifier = info.redirects[s] ?? s;
      const module = modules[specifier] as DenoModuleNpm;
      const value = s.slice(s.lastIndexOf("@") + 1);
      const key = info.npmPackages[module.npmPackage].name;
      return [key, value];
    }
    // jsr:
    const key = s.slice(5, s.indexOf("@"));
    const value = s.slice(s.lastIndexOf("@") + 1);
    return [key, value];
  }));
}

async function collectDeps(
  roots: Record<string, string>,
): Promise<Record<string, string>> {
  let deps: Record<string, string> = {};

  for (const root of Object.values(roots)) {
    const info = await denoInfo(root);
    deps = { ...deps, ...extractNpmOrJsr(info) };
  }

  return deps;
}

interface DenoInfo {
  roots: string[];
  modules: DenoModule[];
  redirects: Record<string, string>;
  packages: Record<string, string>;
  npmPackages: Record<string, NpmPackage>;
}

type DenoModule = DenoModuleTs | DenoModuleDts | DenoModuleJs | DenoModuleNpm;

interface DenoModuleTs {
  kind: "esm";
  dependencies?: DenoDependency[];
  local: string;
  mediaType: "TypeScript";
  specifier: string;
}

interface DenoModuleDts {
  kind: "esm";
  dependencies?: DenoDependency[];
  local: string;
  mediaType: "Dts";
  specifier: string;
}

interface DenoModuleJs {
  kind: "esm";
  dependencies?: DenoDependency[];
  typesDependency?: DenoTypeDependency;
  local: string;
  mediaType: "JavaScript";
  specifier: string;
}

interface DenoModuleNpm {
  kind: "npm";
  specifier: string;
  npmPackage: string;
}

interface DenoDependency {
  specifier: string;
  code?: {
    specifier: string;
  };
  type?: {
    specifier: string;
  };
}

interface DenoTypeDependency {
  specifier: string;
  dependency: {
    specifier: string;
  };
}

interface NpmPackage {
  name: string;
  version: string;
  dependencies: string[];
}
