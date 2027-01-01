# Orbita Online

**A Windows launcher for sharing game builds with a small playtest group.** Publish a folder once, then send the files that changed. Players find the latest release in a shared catalog and update their installed copy without unpacking another ZIP.

![Orbita Online store showing the featured update and illustrated game catalog](docs/store.png)

**Development has ended at version 0.3.0.** You can fork this project under the [MIT License](LICENSE) and [run your own deployment](docs/setup.md).

| Component | Implementation |
| --- | --- |
| Desktop client | Rust 2024, Tao, Wry, Microsoft Edge WebView2 |
| Interface | Embedded HTML, CSS and JavaScript, English by default with a Russian translation |
| Backend | Node.js on Vercel Functions |
| Storage | Private Vercel Blob, with an optional Cloudflare R2 adapter for data blocks |
| Audience | Up to ten accounts per deployment |

## Why Orbita exists

A playtester might need a new level file while the executable and hundreds of textures stay the same. Sending a fresh archive makes everyone download the same data again. Orbita gives each build a file manifest. The launcher compares the installed files with that manifest before it downloads anything.

In a two-account test, replacing a three-byte file with a four-byte file transferred four bytes of game data to the player. A second integrity check downloaded zero game bytes. Those figures exclude API requests, manifests, TLS overhead and internal storage traffic.

## What players see

![A sample game page showing the author, version, install size and download size](docs/game-page-0.3.0.jpg)

The screenshot uses a sample project. Each deployment starts with an empty catalog.

- **Store** — Search by title, filter games and projects, sort by name, size or recent publication.
- **Library** — Install a build, launch its executable, open the installation folder or repair damaged files.
- **Profiles** — Add an avatar and a short bio. Visit an author's profile to see their releases.
- **Updates** — When a new revision arrives, the Play button changes to Update. The game page shows the installed size and an estimate of the next download separately.
- **Projects** — A folder without a Windows executable opens in File Explorer.

## Your library and friends

The banner shows the next action on this PC. Use the arrows to switch releases. Authors can choose one of six illustrated covers or upload an image. A star saves a title to **Library → Favorites**. **Recently played** includes projects opened in Explorer. On another PC you can install a favorite directly from its card.

Select the download arrow in the top bar to check progress, average speed and estimated time left. You can browse while a transfer runs. Orbita handles one installation at a time. Closing the window normally keeps Orbita running in the Windows notification area. Right-click its icon and choose **Exit** to quit. Let the current download finish first.

- **Settings** controls animations, closing behavior, sounds, notification categories and visibility. **Appear offline** hides your status and activity from other members. Download lists and signed comments remain visible.
- **Notifications** keeps the last 40 enabled events on this device. An active window displays a short message. In the background Orbita asks Windows to show a notification. Windows settings may silence it. The launcher checks for changes about once a minute while running.
- **Profiles** can use a custom avatar, frame and planetary background. Playtime follows the executable launched by Orbita while the launcher is running. A game that starts another process and immediately quits can report less time.
- **Comments** support up to 800 characters. You can edit or delete your own comments. Project authors can also delete other members' comments on their projects.

Account preferences, profile appearance, favorites, launch history and time sync through the group server. Each PC keeps its own installations and saves. Deploy the updated API, including `server/community.mjs`, before distributing a new launcher.

## Managing a game or project

Open a title to see its author and the **Downloaded by** list. Select a name to open that player's profile. Starting with 0.3.0 the launcher reports a successful installation to the group. The list counts each account once, including after updates or a local uninstall. Players with older installations can use **Verify files** in 0.3.0 to register a successful check.

- **Folder** opens the installed build in File Explorer. Use **Copy path** under **Install location** to copy the absolute directory. The path stays on this computer.
- **Uninstall** deletes this profile's local installation, including saves stored in its folder and the previous build. Back up any files you want to keep before confirming.
- **Remove from store** is available only to the author. It removes the listing for the whole group. The original source folder stays intact. Installed copies remain usable in the Library on 0.3.0, with no further downloads or updates.

## Getting started

### Choosing a language

Select **EN** or **RU** in the top bar, either before signing in or while browsing the catalog. Orbita remembers the selection on this device and syncs changes made while signed in. It changes interface labels, dates, sizes and status messages. Player names, filenames and release notes stay in their original language.

### Joining an existing group

![Orbita Online sign-in screen with a blue planet and an astronaut](docs/sign-in.jpg)

Ask the maintainer for the Windows build configured for that group. Each deployment has its own catalog and accounts. The public source tree contains no working invitation to a private deployment.

1. Run the launcher on Windows 10 or 11 x64 with WebView2 Runtime installed.
2. Select **Register**. Choose a unique nickname and a password of at least eight characters. There is no email recovery flow yet.
3. Open **Store**, select a project and check the author and size.
4. Click **Install**. Once the download passes verification, use **Play** or **Open** in **Library**.

### Running your own deployment

Follow the [setup guide](docs/setup.md) for the complete Windows build, private storage setup and verification commands.

For a local compile and offline test, run the following from a Visual Studio x64 developer shell with Rust and Node.js installed.

```powershell
node scripts/configure.mjs https://example.invalid
npm --prefix server test
cd client
cargo test --release --locked
cargo build --release --locked
```

The example domain deliberately has no service. To sign in, configure your deployment's HTTPS origin, deploy the matching server and rebuild the client. The resulting file is `client/target/release/orbita.exe`.

## Publishing a build

1. Export your game to a clean folder. Check for saved passwords, debug files, personal data and other files that should stay private.
2. Click **Upload**. Set the title and version, add a description and select a cover image if you want one.
3. Review the file list. Select the game's executable or choose the folder-only project option.
4. Publish. Everyone in the group can now see the release. Only its author can publish another revision of that project.

| What changed? | Which option to use |
| --- | --- |
| One file at an existing path | Select **Replace one file** and verify the destination. |
| Several changes, additions or deletions | Select **Full build** and choose the complete new folder. Files missing from the new manifest are removed from the managed installation. |

Use a new version label for each release. List the changes and tell testers what to check. Players can refresh the catalog manually if they want to update immediately.

## How updates work

The Rust client calculates SHA-256 hashes and reuses content already present in the preceding release. It packs new data into blocks of up to 3 MiB. Each file entry records the block IDs, offsets and lengths needed to reconstruct it.

On installation the client checks local file contents, reuses matching files and requests missing byte ranges. The server can read a complete block internally while returning only the requested ranges. The client verifies downloaded files in a staging directory before swapping it into place. It keeps the previous installation until the next swap.

**The unit of change is a file.** Editing one asset inside a large ZIP or PAK changes that entire file. Split frequently edited assets into separate files or smaller bundles to keep updates small.

See [architecture and operational limits](docs/architecture.md) for the data model, storage accounting and failure modes.

## Scope and trust

Orbita is designed for a small group whose members trust each other. A downloaded game runs with the player's Windows permissions. Integrity checks detect corruption but do not establish whether an executable is safe. The launcher does not scan files for malware, sandbox game processes or synchronize saves.

The repository includes the desktop and server source. Production credentials, account data, release files and the maintainer's configured binary are intentionally excluded.

## License

Orbita Online is available under the [MIT License](LICENSE). You may use, modify and distribute the software, including commercially. Keep the copyright and license notice with copies or substantial portions of the software. Third-party dependencies retain their own licenses. Games shared through Orbita belong to their respective owners.

## Repository layout

| Path | Contents |
| --- | --- |
| [client/src](client/src) | Desktop bridge, catalog, transport, file verification and installation |
| [client/ui](client/ui) | WebView interface and bundled artwork |
| [server/api/orbit.mjs](server/api/orbit.mjs) | Authentication, profiles, release publishing and data transfer |
| [server/community.mjs](server/community.mjs) | Comments, privacy, presence, favorites and play history |
| [scripts](scripts) | Deployment configuration and a small Windows test fixture |
| [docs](docs) | Setup, screenshots and operational notes |
