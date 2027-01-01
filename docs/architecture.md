# Architecture and operating limits

## Desktop

The application uses Tao for the Windows event loop and Wry for the embedded WebView2 window. The interface sends JSON messages to the Rust worker. The worker performs filesystem and network operations and posts progress and responses back to the UI.

| Module | Responsibility |
| --- | --- |
| `main.rs` | Window, embedded resources, process lock and IPC |
| `app.rs` | Session lifecycle, local catalog, publishing and user actions |
| `model.rs` | Manifest types, Windows path validation, hashing and persistence |
| `net.rs` | HTTPS requests, block packing, range downloads and integrity checks |
| `install.rs` | Folder scans, staging, recovery and executable launch |
| `tests.rs` | Path rules, interrupted installation recovery and opt-in online tests |

The launcher stores its session locally. Treat the data directory as private. The account and the catalog live on the server. Each computer keeps its own installed files and saves.

## Server

The Node.js function serves one API route. Queries select the operation. A plain GET returns the service version. The catalog stamp lets clients check for changes before requesting a complete catalog.

- **Accounts.** Registration and login check the edition digest. Passwords use scrypt with a per-user salt. The service stores hashes of session tokens. Sessions expire after 30 days and each user can have up to four recent tokens.
- **Catalog.** A compressed private state object contains account records and game manifests. The client receives only the public profile fields and catalog data. Conditional writes use object ETags to detect concurrent changes. Refresh and retry a conflicting publication.
- **Blocks.** The client identifies blocks by content hash. A download supplies the required ranges inside a block. Files reconstructed in staging must match their manifest hashes before they can be installed.
- **Updates.** A project ID stays stable. The server checks the author and the next revision. A full build replaces the previous manifest. A single-file release preserves all other paths.

## Install records and removal

After a successful install or verification, the client reports the project ID. The server derives the account ID from the session and records each account once per project. The list is visible to signed-in members and survives new releases. A player can retry a failed report with **Verify files**. Records are client reports and do not establish current ownership or activity.

Unpublishing checks the owner and release revision before saving the catalog. Retired IDs cannot be published again. Cleanup targets only blocks absent from the remaining manifests and runs after the catalog write. The desktop client discovers unlisted installations from their local manifests. Local uninstall clears the rollback and staging folders before removing the active copy to prevent automatic recovery of an older release.

## Limits

| Resource | Current implementation |
| --- | --- |
| Accounts | 10 per deployment |
| Default active file budget | 900,000,000 bytes, about 858 MiB across the group |
| Optional R2 active file budget | 9,000,000,000 bytes |
| Maximum upload block | 3 MiB |
| Files per build | 100,000, also subject to manifest size |
| Publish request | Less than 4 MiB of metadata, including the cover |
| Compressed state | Less than 3,400,000 bytes |

These values are application limits. Storage providers can impose separate limits on requests, transfer, compute and retained objects. The client reserves room for changed files during publication. Interrupted uploads can leave unreferenced blocks, and partially reused blocks can occupy more storage than the estimated active size. Monitor the provider's usage dashboard and keep independent backups.

## Optional R2 storage

The server can store data blocks in a private S3-compatible Cloudflare R2 bucket. The catalog and accounts continue to use Vercel Blob. Supply `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY` and `R2_SECRET_KEY` in the server environment only.

On an existing deployment, pause publishing, back up the state and copy every live object under `v2/data/` to the new bucket using identical keys. Verify the copied content before switching. Test installation and repair from a clean profile before removing any previous storage. The R2 adapter has not been tested against a live bucket in this version.

## Recovery and trust boundaries

The installer builds a staging tree, reusing matching local files with hard links where possible. It preserves untracked files when their paths do not conflict with the new release. It moves the current tree aside before promoting the verified staging tree. If interrupted between those moves, it can restore the previous installation. The next successful swap can remove that previous copy. Store important saves outside managed release paths.

A hash comparison detects corruption against the supplied manifest. Authors still control the content they publish. This service assumes trusted members and a trusted server operator. There is no publisher signature verification, application sandbox, email recovery or cloud save service. Avoid exposing a configured launcher and its registration value to an unrestricted public audience.

## Community and desktop integration

A separate Rust worker reads the active session for each authenticated `hub` request. This lets users view a discussion during installation. A native timer checks for changes every minute, including while the main window is hidden. Windows Shell provides the notification icon and background alerts.

The server stores preferences, per-device activity counters, short-lived presence and comments in a separate private object at `v2/community.gz`. Concurrent updates use conditional writes with retries. Presence expires after four minutes without a heartbeat. The server filters the response according to each member's privacy settings and checks comment ownership on every mutation. Playtime and launch counts come from trusted clients. The service takes the maximum observed totals for each device before adding them across devices. Clearing WebView data resets the local device identifier.

Back up this object together with the catalog. The compressed community object is limited to 3.2 MB. Each project supports up to 500 comments. Removing a listing hides its discussion without purging the stored messages.
