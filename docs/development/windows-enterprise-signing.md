# Windows enterprise signing (integration candidate)

The direct GitHub-hosted alternative is evaluated separately in
[GitHub-hosted Certum signing smoke](./windows-hosted-certum-smoke.md).
Keep both candidates disabled for production until a real first signature
and the chosen build topology have passed acceptance.

This is an opt-in release integration for CodeSignAuto v0.1.7. It has passed
local protocol and packaging-hook tests, not real enterprise signing or
production release acceptance. The existing unsigned default and Store MSIX
workflow do not change.

## Supported scope

The unified `release:package` path can opt in for Windows x64/arm64 NSIS and
portable ZIP. The hook signs the staged GoodBuddy.exe, the generated NSIS
uninstaller, and the final setup EXE, using the single approved enterprise
certificate and SHA-256. It does not re-sign unrelated third-party
executables, mutate dependency caches, or attempt to sign ZIP files.
The packaging entry point independently verifies the staged application and
setup EXE before creating the portable archive or final manifest.

The client uses an idempotency key per operation and input, checks both
input and result hashes, and only accepts the signed output after native
Windows verification of the pinned certificate, Authenticode, and RFC3161
timestamp. It does not permit plain HTTP except on loopback. MSI native verification now independently checks the embedded CMS, SHA-256 signer and RFC3161 timestamp, and passed a real vendor-signed MSI fixture on Windows. CAT is not supported. Production MSI packaging/signing is not integrated yet: the enterprise signing flag continues to reject MSI and MSIX builds rather than silently emitting unsigned artifacts.

## Configuration

Set these only for the approved native Windows packaging job after the signing
service has passed acceptance. Do not place real tokens in source, repository
variables, command-line arguments or logs.

| Variable | Purpose |
| --- | --- |
| GOODBUDDY_WINDOWS_SIGN_ENABLED | Explicit true to require signing; unset/false preserves existing behavior |
| GOODBUDDY_WINDOWS_SIGN_URL | Verified HTTPS service endpoint or loopback HTTP endpoint |
| GOODBUDDY_WINDOWS_SIGN_TOKEN | Injected from protected CI secret storage, not a general repository variable |
| GOODBUDDY_WINDOWS_SIGN_OPERATION_ID | Stable build identifier, preserved on retries, unique per intended release/architecture |
| GOODBUDDY_WINDOWS_SIGNTOOL | Absolute path to a Microsoft-signed Windows SDK SignTool executable |

The unified packaging entry point supplies the staging root and target
architecture to the callback. Do not set these yourself. A direct
electron-builder invocation with the signing flag is rejected, so use
`npm run release:package -- --platform windows --arch x64 --skip-build`
(or arm64) after the normal validated source build on the appropriate
Windows runner. This is the intended operator command after acceptance,
not an instruction to perform a local production build.

No GitHub-hosted runner network access or secret configuration has been
established. Do not expose the signer publicly merely to reach a runner.
Use a protected connection and approved release jobs; untrusted PR jobs
must not receive the signing credential.

## Verification and outstanding work

`node --test build/windows-signing/*.test.cjs` runs the HTTP client and
hook tests with simulated payloads; no private key is used. Both native
architectures still require a real build with the actual service, native
verification of the final setup EXE, extraction/inspection of portable
GoodBuddy.exe and verification of the installed application and uninstaller.
Confirm the actual service accepts Electron Builder's resource-edited inputs,
returns the documented MIME type, and timestamps with the expected policy.
Measure upload size/time and memory on real release artifacts. The current
client holds an input snapshot in memory and permits up to 512 MiB;
larger artifacts require an explicit implementation adjustment.

The service certificate pin and serial in the verifier are taken from the
independently confirmed issued enterprise certificate, not from the file
being tested. On renewal update the approved certificate identity before
producing a release. The native PE verifier has separately been tested on
an existing signed CodeSignAuto installer and rejected a mismatched signer,
incorrect file hash and unsigned input. It does not prove SmartScreen
reputation, clean-machine installation behavior, or successful company
private-key use. Actual MSI acceptance, release CI wiring and production
publication remain separate steps.
