# GitHub-hosted Certum signing smoke (candidate)

This candidate evaluates the direct GitHub-hosted Windows route before
changing the existing CodeSignAuto release integration or production CI.
The enterprise certificate was issued by Certum; the private key remains in
its cloud service. This workflow does not require a mobile app, a persistent
MateBook session, or a public signing service endpoint.

## What has been verified

- The approved certificate DER SHA-256 is
  `E043B081601091935B53B2E157A4E1B302F97A3CD048CA38FD86DF587B668CFF`;
  serial `49B0ABEE5382524644B302D86B4225EB`; SHA-1 selection thumbprint
  `B3CC2A75D3AF9D3B89FFFEDCDF75FBF54D0EFF94`.
  These are public certificate identifiers, not secrets.
- The official SimplySign Desktop 9.4.4.92 x64 MSI was previously downloaded
  and verified on MateBook. Its official URL returned HTTP 200 and the
  expected Content-Length 273982464 on 2026-12-16. The smoke pins the
  independently measured SHA-256 and requires a valid Asseco signature
  before installing. This intentionally uses the known version, not a
  floating latest URL. Certum currently also lists 9.4.5.95 on its official
  software page; changing the pin requires repeating verification.
- The third-party setup action
  https://github.com/dismine/windows-app-signing-setup-action/tree/89ae3b032d4bc7a5b98d1a42a34e61ecb6faad64
  was inspected as evidence of automated login using SimplySign Desktop.
  It depends on a GUI, clipboard/SendKeys and retry heuristics, so this
  candidate does not execute it or pass credentials to it. Our narrower
  first-sign test uses Windows UI Automation to identify two exact input
  controls and an invokeable submit button, with no blind keyboard typing
  or automatic retries. Qt accessibility support and actual login still
  require hosted Windows testing.
- The local TOTP generator passes the 18 RFC 6238 test vectors (three
  hash algorithms, six time values) and rejects malformed or ambiguous URIs.
  It requires explicit algorithm/digits/period, rather than guessing
  the provider's defaults. If the real URI omits one, confirm non-secret
  parameters against the provider before adjusting it.
- The independent PE Authenticode/RFC3161 verifier was previously tested
  on real Windows against a known vendor-signed EXE and negative fixtures.

## Execution order

1. Review and land this smoke-only change on the default main branch. A
   workflow_dispatch workflow must exist on the default branch. Do not tag
   or publish a desktop release for this test. Keep the CodeSignAuto build
   candidate disabled.
2. In Actions, select **Windows enterprise signing smoke**, Run workflow,
   choose main, leave real_sign false. This runs public RFC vector tests,
   downloads and verifies the official MSI, installs it silently, verifies
   the installed client and Microsoft SignTool, compiles a harmless EXE
   that prints 12345, probes the login UI controls without credentials, and
   stops the client. No private key is used.
3. Only after reviewing the successful preflight and confirming Certum
   permits this use of the account, the repository administrator creates a
   dedicated environment `windows-enterprise-signing`, restricts deployments
   to the main branch (selected branch policy, no tags), and configures
   required reviewer(s) according to the enterprise owner's policy. On a
   public repository these protection rules are supported. If the only
   authorized owner is the reviewer, do not enable prevent-self-review
   without another authorized reviewer. Do not use repository-wide secrets.
4. In the protected environment, set the two environment secrets
   `CERTUM_USERNAME` (the issued account email) and `CERTUM_OTP_URI`
   (the complete activation URI obtained locally from the activation page).
   Do not paste the URI into chat, issues, logs, source files, repository
   variables, or online QR readers. Keep the activation material in
   organization-approved secret storage. The public certificate identifiers
   are already pinned in source; no CERTUM_KEY_ID secret is required.
5. Run the same workflow on main with real_sign true. The protected job
   repeats installation and control checks on its own fresh x64 runner,
   passes the two secrets only to the final local signing step, and attempts
   one login. The fixture has fixed source and no arbitrary file/path input.
   It signs a copy only, checks certificate DER hash/serial/private key/EKU,
   uses SHA256 and Certum RFC3161 timestamping, runs native verification,
   checks the signed fixture's exit/output and preserves the unsigned
   fixture. No release is created, no signing port opened.
6. Record the actual Actions run and verified result. Only then choose
   the production implementation. Certum's official Windows requirements
   currently list x86-64, not native ARM64. ARM64 package signing may be
   performed on x64 (Authenticode is not dependent on execution architecture),
   but the inner/outer NSIS signing order must be preserved. Do not assume
   the current native arm64 runner supports SimplySign Desktop. Test the
   exact packaging topology, installer size, nested signatures, portable
   extraction and installed uninstaller before enabling release CI.

## Limits

No GitHub Actions run or credential configuration is performed by adding
these files. The owner must authorize the real signing environment and
activation credential handling. The repository access identity observed on
2026-12-16 has push but not admin permissions; no environment creation or
secret setting was attempted. A direct GitHub login may fail on a new
version dialog, UI Automation compatibility, provider policy, account
activation, session or network conditions. A failed preflight is evidence
to investigate rather than a reason to enter credentials blindly. The
manual smoke workflow is not a complete production build integration,
and it does not replace the separate CodeSignAuto option.

Official references:
- https://support.certum.eu/en/software/procertum-smartsign/
- https://support.certum.eu/en/how-to-activate-code-signing-simplysign/
- https://docs.github.com/en/actions/how-tos/deploy/configure-and-manage-deployments/manage-environments
- https://www.rfc-editor.org/rfc/rfc6238
