# R9 dependency security and Windows release

The initial full registry audit exited 1 with 37 package findings. The development dependency `tar@7.5.24` accounted for the one high-severity package finding, with the rest moderate. The production-only audit exited 0 with zero findings. `npm ls tar` and `npm explain tar` showed build-time paths through Electron Builder 26.18.0, app-builder-lib 26.18.0 and its node-gyp 12.4.0 toolchain.

The updated manifest and lockfile resolve tar to 8.1.8 and vulnerable modern minimatch versions to 11.0.13. The clean candidate audit removed all high and critical findings and the minimatch advisories. Its production-only audit again exited 0 with zero findings. The full audit exited 1 with 34 moderate package findings, all tracing to the single direct advisory on development glob 7.2.3. [Node-tar advisory](https://github.com/advisories/GHSA-7c32-79xj-j3jp) · [Minimatch advisory](https://github.com/advisories/GHSA-c859-jr93-m5j4) · [Glob advisory](https://github.com/advisories/GHSA-c6wh-w8c3-cv3g)

Glob 7.2.3 remains in legacy build and test consumers. The registry identifies 14.0.6 as the earliest patched version. Legacy Jest and related tooling use the glob 7 callback interface, so replacing that shared major across the tree would alter the verified toolchain. The documented advisory affects absolute ignore rules when the checkout root or working directory contains braces. This release uses a brace-free workspace, reviewed packaging inputs and an explicit package file list. The package advisory remains open.

The isolated source copy had neither `node_modules` nor `dist` before the pinned npm 11.21.3 clean install. Node 24.12.0 satisfies the host toolchain. The clean command exited 0 and installed 983 packages. Lint and the 90-test clean regression exited 0. The release uses Electron 44.12.2, its embedded Node 24.23.0 runtime, and the Windows x64 better-sqlite3 13.2.0 Node-API prebuild.

## Package evidence

The Windows x64 directory package and NSIS installer built successfully. The unpacked executable passed the full accounting and authorization smoke. Six build resources, including the Main, Preload, renderer and worker files, and seven migrations matched their source bytes. The native x64 SQLite binding was present and the development tar package was absent from the ASAR.

The installer was 134,414,074 bytes. Its file and product versions were 1.0.0 and Authenticode reported `NotSigned`. SHA-256 is `5BA1203C11C4B8EEEE0DDC2EF62AD653C1FF43E8080FC4F0E94EAE19B962A13A`. 7-Zip verified all 147 embedded files and exited 0, reporting trailing installer data after the embedded archive. The extracted executable, ASAR, x64 SQLite binding and seven SQL migrations matched the release build by SHA-256. [Windows NSIS installer](<../../release/phase2-clean-candidate/release/phase2-release/Financial Accounting System-Setup-1.0.0-x64.exe>)

## Installer lifecycle

Windows Sandbox is unavailable. The Windows authorization policy denied Hyper-V enumeration when checked inside and outside the workspace sandbox. A disposable install environment or account could not be verified. Installer interface, installation, shortcuts, upgrade, uninstall and reinstall on an installed system are therefore **NOT VERIFIED**. No installer lifecycle test was performed on the workstation's actual application profile.

The assisted installer configuration uses per-user scope and does not enable automatic app-data deletion. Inspection of the bundled NSIS uninstaller template found that the data-deletion branch requires explicit request or build-time enablement. This establishes the configured retention intent. Lifecycle proof remains open. Unsigned Windows executables may trigger SmartScreen or organization policy prompts. [Electron Builder NSIS documentation](https://www.electron.build/v26/docs/nsis/) · [Microsoft SmartScreen documentation](https://learn.microsoft.com/windows/apps/package-and-deploy/smartscreen-reputation)
