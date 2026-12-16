// Prepares the bundled Cua Driver for the built-in Computer Use MCP. The release
// archive is pinned in resources/cua-driver-artifacts.lock.json and verified by
// byte size and SHA-256 before anything is extracted. Only the driver
// executable and its license notices enter the package.
const { createHash } = require("node:crypto");
const { chmod, copyFile, mkdir, readdir, readFile, rename, rm, writeFile } = require("node:fs/promises");
const { existsSync } = require("node:fs");
const { basename, join } = require("node:path");
const tar = require("tar");
const { unzipSync } = require("fflate");
const { sha256File } = require("./file-hash.cjs");

const noticeFiles = ["LICENSE", "THIRD_PARTY_NOTICES.md"];

// GoodBuddy launches the driver with this user policy (CUA_DRIVER_POLICY_FILE).
// Every current tool stays available. Withheld: installing optional extensions
// (the perception extension is AGPL-licensed and must be installed by the user,
// not by an agent) and tools upstream has deprecated for removal, which only
// spend the model's tool budget.
const policyFile = "goodbuddy-policy.rego";
const policy = `package cua.policy

import rego.v1

withheld := {"install_extension", "get_accessibility_tree", "replay_trajectory", "install_ffmpeg"}

default allow := false

allow if not input.tool in withheld
`;

async function readLock(projectDir) {
  return JSON.parse(await readFile(join(projectDir, "resources", "cua-driver-artifacts.lock.json"), "utf8"));
}

async function downloadArchive(cacheDirectory, target) {
  const file = join(cacheDirectory, basename(new URL(target.url).pathname));
  if (existsSync(file) && (await sha256File(file)) === target.sha256) return file;
  const response = await fetch(target.url, { redirect: "follow" });
  if (!response.ok) throw new Error(`Unable to download Cua Driver: HTTP ${response.status} ${target.url}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length !== target.size || createHash("sha256").update(buffer).digest("hex") !== target.sha256) {
    throw new Error(`Integrity verification failed for ${target.url}`);
  }
  const partial = `${file}.partial-${process.pid}`;
  await writeFile(partial, buffer);
  await rename(partial, file);
  return file;
}

async function findFiles(root, names) {
  const found = new Map();
  const pending = [root];
  while (pending.length > 0) {
    const directory = pending.pop();
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      if (entry.isDirectory()) pending.push(path);
      else if (entry.isFile() && names.includes(entry.name) && !found.has(entry.name)) found.set(entry.name, path);
    }
  }
  return found;
}

// Release archives hold one top-level folder; nested copies (for example inside
// CuaDriver.app on macOS) are ignored.
function isWantedTopLevelEntry(path, names) {
  const segments = path.replace(/\\/gu, "/").split("/").filter(Boolean);
  return segments.length <= 2 && names.includes(segments.at(-1));
}

async function extract(archive, format, staging, names) {
  const extracted = join(staging, "archive");
  await mkdir(extracted, { recursive: true });
  if (format === "zip") {
    const entries = unzipSync(await readFile(archive), {
      filter: (file) => isWantedTopLevelEntry(file.name, names)
    });
    for (const [name, data] of Object.entries(entries)) {
      if (data.length > 0) await writeFile(join(extracted, basename(name)), data);
    }
  } else if (format === "tar.gz") {
    await tar.x({ file: archive, cwd: extracted, filter: (path) => isWantedTopLevelEntry(path, names) });
  } else {
    throw new Error(`Unsupported Cua Driver archive format: ${format}`);
  }
  const found = await findFiles(extracted, names);
  const missing = names.filter((name) => !found.has(name));
  if (missing.length > 0) throw new Error(`Cua Driver archive is missing ${missing.join(", ")}`);
  return found;
}

function readyIdentity(key, lock, target) {
  return JSON.stringify({ key, version: lock.version, sha256: target.sha256, policy, thinned: key.startsWith("darwin-") });
}

const machOCpuTypes = { x64: 0x01000007, arm64: 0x0100000c };
const MH_MAGIC_64 = 0xfeedfacf;

/**
 * Returns the single-architecture slice of a Mach-O universal binary, like
 * `lipo -thin`, so each macOS package carries only the driver it can run. The
 * slice keeps its own code signature; packaging re-signs it with GoodBuddy's.
 * Works on any build host because it only copies bytes.
 * @param {Buffer} binary
 * @param {"x64"|"arm64"} architecture
 */
function thinMachO(binary, architecture) {
  const cpuType = machOCpuTypes[architecture];
  if (cpuType === undefined) throw new Error(`Unsupported macOS architecture: ${architecture}`);
  const assertSlice = (slice) => {
    if (slice.length < 8 || slice.readUInt32LE(0) !== MH_MAGIC_64 || slice.readUInt32LE(4) !== cpuType) {
      throw new Error(`Cua Driver has no 64-bit Mach-O slice for ${architecture}`);
    }
    return slice;
  };
  if (binary.length < 8) throw new Error("Cua Driver macOS binary is truncated");
  const magic = binary.readUInt32BE(0);
  if (magic !== 0xcafebabe && magic !== 0xcafebabf) return assertSlice(binary);
  const wide = magic === 0xcafebabf;
  const count = binary.readUInt32BE(4);
  const entrySize = wide ? 32 : 20;
  for (let index = 0; index < count; index += 1) {
    const entry = 8 + index * entrySize;
    if (entry + entrySize > binary.length) break;
    if (binary.readUInt32BE(entry) !== cpuType) continue;
    const offset = wide ? Number(binary.readBigUInt64BE(entry + 8)) : binary.readUInt32BE(entry + 8);
    const size = wide ? Number(binary.readBigUInt64BE(entry + 16)) : binary.readUInt32BE(entry + 12);
    if (offset + size > binary.length) throw new Error("Cua Driver universal binary is truncated");
    return assertSlice(binary.subarray(offset, offset + size));
  }
  throw new Error(`Cua Driver universal binary has no ${architecture} slice`);
}

/**
 * @param {string} projectDir
 * @param {NodeJS.Platform} platform electron platform name
 * @param {"x64"|"arm64"} architecture
 */
async function prepareCuaDriverResources(projectDir, platform, architecture) {
  const lock = await readLock(projectDir);
  const key = `${platform}-${architecture}`;
  const target = lock.targets[key];
  const targetDirectory = join(projectDir, ".runtime-resources", `cua-driver-${architecture}`);
  if (!target) {
    // Unsupported targets ship an empty folder; the app reports Computer Use as unavailable.
    await rm(targetDirectory, { recursive: true, force: true });
    await mkdir(targetDirectory, { recursive: true });
    return;
  }
  const executable = platform === "win32" ? "cua-driver.exe" : "cua-driver";
  const identity = readyIdentity(key, lock, target);
  const readyPath = join(targetDirectory, "ready.json");
  try {
    const ready = JSON.parse(await readFile(readyPath, "utf8"));
    if (ready.identity === identity &&
      (await sha256File(join(targetDirectory, executable))) === ready.executableSha256) {
      return;
    }
  } catch {
    // Rebuild a missing, stale or incomplete bundle.
  }

  const cacheDirectory = join(projectDir, ".runtime-resources", "cache", "cua-driver");
  await mkdir(cacheDirectory, { recursive: true });
  const archive = await downloadArchive(cacheDirectory, target);
  const staging = `${targetDirectory}.staging-${process.pid}`;
  await rm(staging, { recursive: true, force: true });
  await mkdir(staging, { recursive: true });
  try {
    const names = [executable, ...noticeFiles];
    const found = await extract(archive, target.format, staging, names);
    for (const name of names) await copyFile(found.get(name), join(staging, name));
    await rm(join(staging, "archive"), { recursive: true, force: true });
    if (platform === "darwin") {
      const driver = join(staging, executable);
      await writeFile(driver, thinMachO(await readFile(driver), architecture));
    }
    if (platform !== "win32") await chmod(join(staging, executable), 0o755);
    await writeFile(join(staging, policyFile), policy, "utf8");
    await writeFile(readyPath.replace(targetDirectory, staging), `${JSON.stringify({
      identity,
      version: lock.version,
      executableSha256: await sha256File(join(staging, executable))
    }, null, 2)}\n`, "utf8");
    await rm(targetDirectory, { recursive: true, force: true });
    await rename(staging, targetDirectory);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}

module.exports = { prepareCuaDriverResources, readyIdentity, thinMachO };

if (require.main === module) {
  // Development: node build/cua-driver-resources.cjs [platform] [arch]
  const platform = process.argv[2] ?? process.platform;
  const architecture = process.argv[3] ?? process.arch;
  prepareCuaDriverResources(join(__dirname, ".."), platform, architecture)
    .then(() => console.log(`Cua Driver ready in .runtime-resources/cua-driver-${architecture}`))
    .catch((error) => { console.error(error); process.exit(1); });
}
