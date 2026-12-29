// Builds a Runtime package for the ShareServer store:
//   node build/store-runtime-package.cjs pi [--out <directory>]
// writes `<id>-<version>-<platform>-<arch>.gbruntime` (upload it as is) and the
// `.gbruntime.json` descriptor used to register a package hosted elsewhere.
// Versions come from src/main/marketplace/store-runtime-lock.ts. Contract:
// docs/agent-runtime/design/runtime-store.md.
const { createHash } = require("node:crypto");
const { createReadStream } = require("node:fs");
const { mkdir, mkdtemp, rename, rm, stat, writeFile } = require("node:fs/promises");
const { join, resolve } = require("node:path");
const tar = require("tar");
const { buildLockedTree, loadLockModule } = require("./pi-resources.cjs");
const { packRuntimeArchive, ARCHIVE_MANIFEST } = require("./runtime-archive-pack.cjs");

async function sha512Integrity(path) {
  const hash = createHash("sha512");
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return `sha512-${hash.digest("base64")}`;
}

/**
 * Wraps a packed archive directory (runtime-archive-pack.cjs) as a store package.
 * @param {string} directory holds runtime-archive.json and the archive it names
 * @param {object} manifest result of packRuntimeArchive
 * @param {{ platform: string, arch: string, minAppVersion?: string, executables?: string[] }} target
 * @param {string} output
 */
async function writeStorePackage(directory, manifest, target, output) {
  const { platform, arch, minAppVersion, executables } = target;
  const described = {
    ...manifest,
    platform,
    arch,
    ...(minAppVersion ? { minAppVersion } : {}),
    ...(executables ? { executables } : {}),
  };
  await writeFile(join(directory, ARCHIVE_MANIFEST), `${JSON.stringify(described, null, 2)}\n`);
  await mkdir(output, { recursive: true });
  const { runtimeId, version } = manifest;
  const filename = `${runtimeId}-${version}-${platform}-${arch}.gbruntime`;
  const packagePath = join(output, filename);
  const temporary = `${packagePath}.partial`;
  try {
    // ShareServer reads the manifest from the first entry.
    await tar.c({ file: temporary, cwd: directory, portable: true, mtime: new Date(0) }, [ARCHIVE_MANIFEST, manifest.archive]);
    const descriptor = {
      runtimeId,
      version,
      platform,
      arch,
      ...(minAppVersion ? { minAppVersion } : {}),
      filename,
      size: (await stat(temporary)).size,
      sha512: await sha512Integrity(temporary),
    };
    await rename(temporary, packagePath);
    await writeFile(`${packagePath}.json`, `${JSON.stringify(descriptor, null, 2)}\n`);
    return { packagePath, descriptor };
  } finally {
    await rm(temporary, { force: true });
  }
}

async function buildStorePackage(projectDir, runtimeId, output, downloadPackage) {
  const resources = join(projectDir, ".runtime-resources");
  await mkdir(resources, { recursive: true });
  const scratch = await mkdtemp(join(resources, "store-staging-"));
  try {
    const { storeRuntimeLocks } = await loadLockModule(projectDir, scratch, "store-runtime-lock");
    const lock = Object.hasOwn(storeRuntimeLocks, runtimeId) ? storeRuntimeLocks[runtimeId] : undefined;
    if (!lock) throw new Error(`Unknown store Runtime "${runtimeId}"; available: ${Object.keys(storeRuntimeLocks).join(", ")}`);
    const tree = join(scratch, "tree");
    await buildLockedTree(projectDir, lock, tree, downloadPackage);
    const packed = join(scratch, "packed");
    const manifest = await packRuntimeArchive(tree, packed, { runtimeId, version: lock.version });
    return await writeStorePackage(packed, manifest, lock, output);
  } finally {
    await rm(scratch, { recursive: true, force: true });
  }
}

module.exports = { buildStorePackage, writeStorePackage };

if (require.main === module) {
  const { downloadPackage } = require("./runtime-hooks.cjs");
  const [runtimeId, flag, directory] = process.argv.slice(2);
  if (!runtimeId || (flag !== undefined && (flag !== "--out" || !directory))) {
    console.error("Usage: node build/store-runtime-package.cjs <runtimeId> [--out <directory>]");
    process.exit(1);
  }
  const projectDir = join(__dirname, "..");
  buildStorePackage(projectDir, runtimeId, directory ? resolve(directory) : join(projectDir, ".runtime-resources", "store"), downloadPackage)
    .then(({ packagePath, descriptor }) => console.log(`${packagePath}\n${JSON.stringify(descriptor, null, 2)}`))
    .catch((error) => { console.error(error); process.exit(1); });
}
