# Build and deploy Orbita Online

## Prerequisites

- Windows x64 with Microsoft Edge WebView2 Runtime.
- Rust stable with the `x86_64-pc-windows-msvc` target and Cargo.
- Visual Studio Build Tools with the Desktop development with C++ workload and Windows SDK. Run the commands in a Developer PowerShell for x64.
- Node.js 22.12 or newer, npm and a signed-in Vercel CLI for deployment.

## 1. Prepare an isolated server

Create a Vercel project for the contents of the `server` directory. Connect a **private** Vercel Blob store to that project. Keep its credentials in the server environment. The client needs only an HTTPS endpoint and an edition value.

From the repository root, substitute your deployment's real origin.

```powershell
node scripts/configure.mjs https://your-project.vercel.app
```

The script generates three ignored files.

| File | Purpose |
| --- | --- |
| `client/endpoint.txt` | The absolute API URL compiled into the client |
| `client/edition.txt` | A random value compiled into builds for your group |
| `server/distribution.json` | The corresponding SHA-256 digest, used by the server during login and registration |

Re-running the script changes the endpoint and keeps a matching edition pair. Back up the edition value privately. Anyone with the EXE can extract it. Share the binary only with your group and use a unique password for each account.

## 2. Deploy the API

```powershell
cd server
npm ci
npm test
vercel link
vercel deploy --prod
cd ..
```

Select your intended project during linking. Deploy from the configured directory so the generated distribution file is included. A Git-only deployment needs a separate private step that recreates that file before the build.

Open the configured `/api/orbit` URL. A healthy API returns `{"service":"Orbita","version":2}`. This check confirms that the function loads. Register a disposable user on a test deployment to check storage access before distributing production builds.

## 3. Build the client

```powershell
cd client
cargo fmt --check
cargo test --release --locked
cargo build --release --locked
cd ..
```

Distribute `client/target/release/orbita.exe` privately. Rebuild it whenever the endpoint or edition changes. No Node.js installation is required on players' computers.

The public build separates its local data by endpoint under `%LOCALAPPDATA%\OrbitaOnline`. An explicit `ORBITA_DATA` directory overrides this location. Do not run two instances against the same directory.

## 4. Optional end-to-end test

The ignored online test publishes disposable projects, downloads files, runs a test executable and edits a profile. Use a separate test deployment and storage account or bucket. The test does not delete the remote fixtures.

Create a local file named `qausers.json` outside the repository with two entries in an array. Each object requires `op`, `name` and `password`. Use `register` on the first run and `login` for accounts you already created. Keep the credentials private.

```powershell
rustc scripts/fixture.rs -o "$env:TEMP\orbita-fixture.exe"
$env:ORBITA_TEST_EXE = "$env:TEMP\orbita-fixture.exe"
$env:ORBITA_TEST_USERS = "C:\path\outside-repo\qausers.json"
cd client
cargo test --release --locked online -- --ignored
```

The fixture writes two bytes to `played.txt` in the installed game's working directory. Use only a trusted fixture. The test also checks that another account cannot replace the author's build, a one-file patch transfers four bytes and a repeated integrity check transfers no game data.

## Troubleshooting

- **A build cannot find an included file.** Run the configuration script from the repository root before invoking Cargo.
- **The API responds but account creation fails.** Check that the Blob store is private, connected to the deployment environment and accessible from the function. Confirm that the client and server use the same edition.
- **A game cannot update.** Close the game, check available disk space and retry. The old installation must be movable during the swap.
- **A release is larger than expected.** Compare individual archive sizes and inspect the exported build folder. The manifest covers the entire selected folder.
