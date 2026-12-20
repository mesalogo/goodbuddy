const { cp, lstat, mkdir, readFile, readdir, rm, writeFile } = require('node:fs/promises');
const { createReadStream, createWriteStream, existsSync } = require('node:fs');
const { createHash } = require('node:crypto');
const { dirname, join, relative } = require('node:path');
const { pipeline } = require('node:stream/promises');
const zlib = require('node:zlib');
const tar = require('tar');
const { dedupeNodeModules } = require('./dedupe-node-modules.cjs');

const ARCHIVE_NAME = 'dsh.tar.zst';
const ARCHIVE_MANIFEST = 'runtime-archive.json';

// Build-only files the DS Web runtime never loads. Paths are relative to node_modules.
const EXCLUDED = [
  /\.(?:js|mjs|cjs|ts|mts|cts)\.map$/u,
  /\.d\.(?:ts|mts|cts)$/u,
  /\.pdb$/u,
  /(?:^|\/node_modules\/)(?:openai|@anthropic-ai\/sdk|effect)\/src\/.*\.(?:ts|tsx|mts|cts)$/u,
  /(?:^|\/node_modules\/)@mixmark-io\/domino\/(?:test|\.yarn)(?:\/|$)/u,
];

function shipDshPath(path) {
  return !EXCLUDED.some((pattern) => pattern.test(path));
}

/** Sorted entries under node_modules so identical inputs give an identical archive. */
async function listArchiveEntries(root) {
  const entries = [];
  let expandedBytes = 0;
  let files = 0;
  async function walk(relativeDirectory) {
    const names = (await readdir(join(root, relativeDirectory))).sort();
    for (const name of names) {
      const path = `${relativeDirectory}/${name}`;
      if (!shipDshPath(path.slice('node_modules/'.length))) continue;
      const status = await lstat(join(root, path));
      entries.push(path);
      if (status.isDirectory()) await walk(path);
      else if (status.isFile()) {
        expandedBytes += status.size;
        files += 1;
      }
    }
  }
  await walk('node_modules');
  return { entries, expandedBytes, files };
}

/**
 * Packs the assembled runtime into one archive so installers and upgrades write
 * two files instead of ~24,000. GoodBuddy extracts it on first DS Web use and
 * reuses that copy until the archive (and so its version) changes.
 */
async function packNativeDshArchive(target, version) {
  const output = join(target, 'package');
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  const { entries, expandedBytes, files } = await listArchiveEntries(target);
  const archivePath = join(output, ARCHIVE_NAME);
  // zstd output depends on how input is chunked, and a live tar stream chunks by
  // timing. Compress a finished tar file in fixed-size reads so identical inputs
  // always give an identical archive (and so an identical version to reuse).
  const tarPath = join(target, 'dsh.tar');
  await pipeline(
    tar.c({ cwd: target, portable: true, noDirRecurse: true, mtime: new Date(0) }, entries),
    createWriteStream(tarPath),
  );
  try {
    await pipeline(
      createReadStream(tarPath, { highWaterMark: 1024 * 1024 }),
      zlib.createZstdCompress({ params: { [zlib.constants.ZSTD_c_compressionLevel]: 12 } }),
      createWriteStream(archivePath),
    );
  } finally {
    await rm(tarPath, { force: true });
  }
  const hash = createHash('sha512');
  let bytes = 0;
  for await (const chunk of createReadStream(archivePath)) {
    hash.update(chunk);
    bytes += chunk.length;
  }
  const digest = hash.digest();
  const manifest = {
    runtimeId: 'dsh',
    version,
    archive: ARCHIVE_NAME,
    sha512: `sha512-${digest.toString('base64')}`,
    bytes,
    expandedBytes,
    files,
  };
  await writeFile(join(output, ARCHIVE_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`DS Web archive: ${files} files, ${(expandedBytes / 1048576).toFixed(1)} MiB -> ${(bytes / 1048576).toFixed(1)} MiB (${manifest.version})`);
  return manifest;
}

// Preserve npm's installed layout (including nested versions) and every package
// asset. The official loader discovers plugins and browser assets at runtime.
async function prepareNativeDshResources(projectDir, platform, architecture, downloadPackage, lockedIntegrity) {
  const target = join(projectDir, '.runtime-resources', `dsh-${architecture}`);
  await rm(target, { recursive: true, force: true });
  await mkdir(target, { recursive: true });
  const visited = new Set();
  function locate(name, from) {
    for (let directory = from; ; directory = dirname(directory)) {
      const candidate = join(directory, 'node_modules', name);
      if (existsSync(join(candidate, 'package.json'))) return candidate;
      if (dirname(directory) === directory) return undefined;
    }
  }
  async function copyPackage(directory) {
    if (visited.has(directory)) return;
    visited.add(directory);
    const manifest = JSON.parse(await readFile(join(directory, 'package.json'), 'utf8'));
    await cp(directory, join(target, relative(projectDir, directory)), { recursive: true, verbatimSymlinks: true });
    const optional = manifest.optionalDependencies ?? {};
    for (const name of Object.keys({ ...manifest.dependencies, ...manifest.peerDependencies, ...optional })) {
      const dependency = locate(name, directory);
      if (dependency) await copyPackage(dependency);
      else if (!(name in optional) && !manifest.peerDependenciesMeta?.[name]?.optional) {
        throw new Error(`DS Web bundle is missing ${name} required by ${manifest.name}`);
      }
    }
  }
  await copyPackage(join(projectDir, 'node_modules', '@deepseek-ai', 'dsh'));
  // Cross-architecture packaging cannot rely on the build host's npm optional
  // selection. Fetch the exact target Sharp packages from the existing lock.
  const sharp = JSON.parse(await readFile(join(projectDir, 'node_modules', 'sharp', 'package.json'), 'utf8'));
  const lock = JSON.parse(await readFile(join(projectDir, 'package-lock.json'), 'utf8'));
  const nativePackages = [`@img/sharp-${platform}-${architecture}`];
  if (platform !== 'win32') nativePackages.push(`@img/sharp-libvips-${platform}-${architecture}`);
  for (const name of nativePackages) {
    const version = sharp.optionalDependencies[name];
    if (!version) throw new Error(`DS Web Sharp does not support ${platform}/${architecture}`);
    const destination = join(target, 'node_modules', 'sharp', 'node_modules', name);
    if (existsSync(join(destination, 'package.json'))) continue;
    const locked = lock.packages[`node_modules/sharp/node_modules/${name}`] ?? lock.packages[`node_modules/${name}`];
    if (locked?.version !== version || !locked.integrity) throw new Error(`Missing locked ${name}@${version}`);
    const integrity = locked.integrity;
    const archive = await downloadPackage(projectDir, name, version, integrity);
    await mkdir(destination, { recursive: true });
    await tar.x({ file: archive, cwd: destination, strip: 1 });
  }
  const koffi = JSON.parse(await readFile(join(projectDir, 'node_modules', 'koffi', 'package.json'), 'utf8'));
  const koffiName = `@koromix/koffi-${platform}-${architecture}`;
  const koffiDestination = join(target, 'node_modules', koffiName);
  if (!existsSync(join(koffiDestination, 'package.json'))) {
    const integrity = await lockedIntegrity(projectDir, koffiName, koffi.version);
    const archive = await downloadPackage(projectDir, koffiName, koffi.version, integrity);
    await mkdir(koffiDestination, { recursive: true });
    await tar.x({ file: archive, cwd: koffiDestination, strip: 1 });
  }
  // npm nests one copy of each shared library under every plugin. Keep a single
  // byte-identical copy where Node's lookup still resolves it for every consumer.
  const deduplicated = await dedupeNodeModules(target);
  console.log(`DS Web dedupe: ${deduplicated.removedPackages} copies, ${deduplicated.removedFiles} files, ${(deduplicated.removedBytes / 1048576).toFixed(1)} MiB removed`);
  const dsh = JSON.parse(await readFile(join(target, 'node_modules', '@deepseek-ai', 'dsh', 'package.json'), 'utf8'));
  await packNativeDshArchive(target, dsh.version);
  return target;
}

module.exports = { prepareNativeDshResources, packNativeDshArchive, shipDshPath };
