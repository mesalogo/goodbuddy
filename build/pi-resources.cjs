// Prepares the Pi Runtime shipped with the installer: the pinned npm tarballs from
// src/main/marketplace/runtime-package-lock.ts, installed with the production
// RuntimeInstallManager (same integrity checks and file trimming as a user install)
// into .runtime-resources/marketplace/pi/<version>/. Pi is JavaScript + WASM, so one
// copy serves every platform and architecture.
const { createHash } = require("node:crypto");
const { mkdir, mkdtemp, readFile, rename, rm, writeFile } = require("node:fs/promises");
const { join } = require("node:path");

const RUNTIME_ID = "pi";
/** Inputs of the prepared copy, relative to the project. */
const SOURCE_FILES = [
  "src/main/marketplace/runtime-package-lock.ts",
  "src/main/marketplace/runtime-install-manager.ts",
  "src/main/marketplace/tar-gz.ts",
];

/** Loads the TypeScript install manager and lock without a separate compile step. */
async function loadInstaller(projectDir, scratch) {
  const { build } = require("esbuild");
  const outfile = join(scratch, "runtime-install-manager.cjs");
  await build({
    stdin: {
      contents: [
        "export { RuntimeInstallManager } from './src/main/marketplace/runtime-install-manager'",
        "export { marketplaceRuntimeLocks, offlineTarballName } from './src/main/marketplace/runtime-package-lock'",
      ].join("\n"),
      resolveDir: projectDir,
      loader: "ts",
    },
    bundle: true,
    platform: "node",
    format: "cjs",
    external: ["electron"],
    outfile,
    logLevel: "silent",
  });
  return require(outfile);
}

/**
 * @param {string} projectDir
 * @param {(projectDir: string, name: string, version: string, integrity: string) => Promise<string>} downloadPackage
 */
async function preparePiResources(projectDir, downloadPackage) {
  const root = join(projectDir, ".runtime-resources", "marketplace", RUNTIME_ID);
  // The prepared copy depends only on the lock and the install code; reuse it while they are unchanged.
  const hash = createHash("sha256");
  for (const file of SOURCE_FILES) hash.update(await readFile(join(projectDir, ...file.split("/"))));
  const sourceSha256 = hash.digest("hex");
  try {
    const ready = JSON.parse(await readFile(join(root, "ready.json"), "utf8"));
    const manifest = JSON.parse(await readFile(join(root, ready.version, "goodbuddy-runtime.json"), "utf8"));
    if (ready.sourceSha256 === sourceSha256 && manifest.runtimeId === RUNTIME_ID && manifest.version === ready.version) {
      return join(root, ready.version);
    }
  } catch {
    // Build a missing, stale or incomplete copy.
  }

  await mkdir(join(projectDir, ".runtime-resources"), { recursive: true });
  const scratch = await mkdtemp(join(projectDir, ".runtime-resources", "pi-staging-"));
  try {
    const { RuntimeInstallManager, marketplaceRuntimeLocks, offlineTarballName } = await loadInstaller(projectDir, scratch);
    const lock = marketplaceRuntimeLocks[RUNTIME_ID];
    const target = join(root, lock.version);

    const { zipSync } = require("fflate");
    const files = {
      "runtime-package.json": [Buffer.from(`${JSON.stringify({ runtimeId: RUNTIME_ID, version: lock.version })}\n`), { level: 0 }],
    };
    for (const pkg of lock.packages) {
      const archive = await downloadPackage(projectDir, pkg.name, pkg.version, pkg.integrity);
      files[offlineTarballName(pkg)] = [await readFile(archive), { level: 0 }];
    }
    const offlinePackage = join(scratch, `${RUNTIME_ID}.gbruntime`);
    await writeFile(offlinePackage, zipSync(files));

    // The install self-check needs Electron; the packaged smoke test covers startup instead.
    const userData = join(scratch, "user-data");
    const manager = new RuntimeInstallManager({
      userDataPath: userData,
      getUpdateSource: async () => "github",
      fetch: () => Promise.reject(new Error("Pi resources are prepared from the npm cache only")),
    });
    const installed = await manager.importArchive(RUNTIME_ID, offlinePackage);

    await rm(root, { recursive: true, force: true });
    await mkdir(root, { recursive: true });
    await rename(installed.rootDirectory, target);
    await writeFile(join(root, "ready.json"), `${JSON.stringify({ sourceSha256, version: lock.version }, null, 2)}\n`, "utf8");
    return target;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

module.exports = { preparePiResources };

if (require.main === module) {
  // Development: node build/pi-resources.cjs prepares the bundled Pi once.
  const { downloadPackage } = require("./runtime-hooks.cjs");
  preparePiResources(join(__dirname, ".."), downloadPackage)
    .then((target) => console.log(`Pi resources ready in ${target}`))
    .catch((error) => { console.error(error); process.exit(1); });
}
