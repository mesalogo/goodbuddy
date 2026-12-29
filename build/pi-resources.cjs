// Prepares the Pi Runtime shipped with the installer: the pinned npm tarballs from
// src/main/marketplace/runtime-package-lock.ts, trimmed and packed into one
// .runtime-resources/marketplace/pi/pi.tar.zst plus runtime-archive.json. Pi is
// JavaScript + WASM, so one archive serves every platform and architecture.
const { createHash } = require("node:crypto");
const { mkdir, mkdtemp, readFile, rename, rm, writeFile } = require("node:fs/promises");
const { join } = require("node:path");
const tar = require("tar");
const { packRuntimeArchive, ARCHIVE_MANIFEST } = require("./runtime-archive-pack.cjs");

const RUNTIME_ID = "pi";
/** Inputs of the prepared archive: the project's lock plus these build scripts. */
const SOURCE_FILES = ["src/main/marketplace/runtime-package-lock.ts"];
const SCRIPT_FILES = [join(__dirname, "pi-resources.cjs"), join(__dirname, "runtime-archive-pack.cjs")];
/** Source maps and type declarations Pi never loads. */
const EXCLUDED_FILES = /\.(?:map|d\.[cm]?ts)$/u;

/** Loads a TypeScript lock module of src/main/marketplace without a separate compile step. */
async function loadLockModule(projectDir, scratch, name) {
  const { build } = require("esbuild");
  const outfile = join(scratch, `${name}.cjs`);
  await build({
    entryPoints: [join(projectDir, "src", "main", "marketplace", `${name}.ts`)],
    bundle: true,
    platform: "node",
    format: "cjs",
    outfile,
    logLevel: "silent",
  });
  return require(outfile);
}

function keepPath(pkg, path) {
  if (EXCLUDED_FILES.test(path)) return false;
  if (!pkg.keep) return true;
  return pkg.keep.some((kept) => (kept.endsWith("/") ? path.startsWith(kept) : path === kept));
}

/** Unpacks the locked npm tarballs, trimmed, into `<tree>/node_modules`. */
async function buildLockedTree(projectDir, lock, tree, downloadPackage) {
  for (const pkg of lock.packages) {
    const archive = await downloadPackage(projectDir, pkg.name, pkg.version, pkg.integrity);
    const destination = join(tree, "node_modules", ...pkg.name.split("/"));
    await mkdir(destination, { recursive: true });
    await tar.x({
      file: archive,
      cwd: destination,
      strip: 1,
      // `filter` sees the path before `strip` (npm tarballs use a `package/` root).
      filter: (path) => keepPath(pkg, path.replace(/^[^/]+\//u, "")),
    });
  }
}

/**
 * @param {string} projectDir
 * @param {(projectDir: string, name: string, version: string, integrity: string) => Promise<string>} downloadPackage
 */
async function preparePiResources(projectDir, downloadPackage) {
  const root = join(projectDir, ".runtime-resources", "marketplace", RUNTIME_ID);
  // The archive depends only on the lock and these scripts; reuse it while they are unchanged.
  const hash = createHash("sha256");
  for (const file of SOURCE_FILES) hash.update(await readFile(join(projectDir, ...file.split("/"))));
  for (const file of SCRIPT_FILES) hash.update(await readFile(file));
  const sourceSha256 = hash.digest("hex");
  try {
    const ready = JSON.parse(await readFile(join(root, "ready.json"), "utf8"));
    const manifest = JSON.parse(await readFile(join(root, ARCHIVE_MANIFEST), "utf8"));
    await readFile(join(root, manifest.archive)).then(() => undefined);
    if (ready.sourceSha256 === sourceSha256 && manifest.runtimeId === RUNTIME_ID && manifest.version === ready.version) {
      return root;
    }
  } catch {
    // Build a missing, stale or incomplete archive.
  }

  await mkdir(join(projectDir, ".runtime-resources"), { recursive: true });
  const scratch = await mkdtemp(join(projectDir, ".runtime-resources", "pi-staging-"));
  try {
    const { piPackageLock: lock } = await loadLockModule(projectDir, scratch, "runtime-package-lock");
    const tree = join(scratch, "tree");
    await buildLockedTree(projectDir, lock, tree, downloadPackage);
    const output = join(scratch, "output");
    const manifest = await packRuntimeArchive(tree, output, { runtimeId: RUNTIME_ID, version: lock.version, label: "Pi" });
    await writeFile(join(output, "ready.json"), `${JSON.stringify({ sourceSha256, version: manifest.version }, null, 2)}\n`, "utf8");
    await rm(root, { recursive: true, force: true });
    await mkdir(join(root, ".."), { recursive: true });
    await rename(output, root);
    return root;
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

module.exports = { preparePiResources, buildLockedTree, loadLockModule, SCRIPT_FILES };

if (require.main === module) {
  // Development: node build/pi-resources.cjs prepares the bundled Pi archive once.
  const { downloadPackage } = require("./runtime-hooks.cjs");
  preparePiResources(join(__dirname, ".."), downloadPackage)
    .then((target) => console.log(`Pi resources ready in ${target}`))
    .catch((error) => { console.error(error); process.exit(1); });
}
