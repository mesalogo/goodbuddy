// Packs a prepared Runtime (`<root>/node_modules`) into one `<runtimeId>.tar.zst` plus
// `runtime-archive.json`, so installers and upgrades write two files instead of
// thousands. GoodBuddy extracts it when the Runtime is installed or first used and
// reuses that copy until the archive changes. See src/main/marketplace/runtime-archive.ts.
const { createReadStream, createWriteStream } = require('node:fs');
const { lstat, mkdir, readdir, rm, writeFile } = require('node:fs/promises');
const { createHash } = require('node:crypto');
const { join } = require('node:path');
const { pipeline } = require('node:stream/promises');
const zlib = require('node:zlib');
const tar = require('tar');

const ARCHIVE_MANIFEST = 'runtime-archive.json';

/** Sorted entries under node_modules so identical inputs give an identical archive. */
async function listArchiveEntries(root, include) {
  const entries = [];
  let expandedBytes = 0;
  let files = 0;
  async function walk(relativeDirectory) {
    const names = (await readdir(join(root, relativeDirectory))).sort();
    for (const name of names) {
      const path = `${relativeDirectory}/${name}`;
      if (!include(path.slice('node_modules/'.length))) continue;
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
 * @param {string} root directory containing node_modules
 * @param {string} output directory receiving the archive and its manifest (recreated)
 * @param {{ runtimeId: string, version: string, include?: (path: string) => boolean, label?: string }} options
 */
async function packRuntimeArchive(root, output, { runtimeId, version, include = () => true, label = runtimeId }) {
  await rm(output, { recursive: true, force: true });
  await mkdir(output, { recursive: true });
  const archiveName = `${runtimeId}.tar.zst`;
  const { entries, expandedBytes, files } = await listArchiveEntries(root, include);
  const archivePath = join(output, archiveName);
  // zstd output depends on how input is chunked, and a live tar stream chunks by
  // timing. Compress a finished tar file in fixed-size reads so identical inputs
  // always give an identical archive (and so an identical digest to reuse).
  const tarPath = join(root, `${runtimeId}.tar`);
  await pipeline(
    tar.c({ cwd: root, portable: true, noDirRecurse: true, mtime: new Date(0) }, entries),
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
  const manifest = {
    runtimeId,
    version,
    archive: archiveName,
    sha512: `sha512-${hash.digest('base64')}`,
    bytes,
    expandedBytes,
    files,
  };
  await writeFile(join(output, ARCHIVE_MANIFEST), `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`${label} archive: ${files} files, ${(expandedBytes / 1048576).toFixed(1)} MiB -> ${(bytes / 1048576).toFixed(1)} MiB (${version})`);
  return manifest;
}

module.exports = { packRuntimeArchive, ARCHIVE_MANIFEST };
