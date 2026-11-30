# Moving Coin Heaven to another computer

Use this guide when you get a new laptop, switch between Mac and Windows, or
want your data on a second machine. It takes about ten minutes, and nothing
leaves your hands: Coin Heaven has no account or sync server, so you move the
files yourself.

If the old computer is lost, stolen or won't start, skip to
[RECOVERY.md](RECOVERY.md). That guide restores from your backup folder.

## What gets moved

All your data is in one folder:

| System | Folder |
|---|---|
| macOS | `~/Library/Application Support/com.coinheaven.app` |
| Windows | `%APPDATA%\com.coinheaven.app` |

On a Mac, open Finder, press `Cmd + Shift + G` and paste the path. On Windows,
paste the path into the File Explorer address bar.

Inside it you will find:

| File | What it is |
|---|---|
| `atlas.db` | Your data: transactions, net worth, portfolio, plans, settings, AI keys. Encrypted. |
| `atlas.keyinfo` | Lets your passphrase or twelve words unlock `atlas.db`. Not secret, but required. |
| `atlas.localkey` | Only there if you chose "Open automatically". It is the key itself, so treat it like a password. |
| `atlas.db-wal`, `atlas.db-shm` | Temporary files. They go away when Coin Heaven closes properly. |

The database file is the same on macOS and Windows, so you can move in either
direction.

## Before you start

- Make sure you know your passphrase or have your twelve recovery words. If you
  chose "Open automatically" you may never have typed either, so find the words
  now, while the old computer still opens.
- Update Coin Heaven on the old computer to the version you will install on the
  new one, or newer. A newer app can open an older database. An older app can't
  open a database a newer version has already upgraded.

## Option 1: copy the data folder (simplest)

Use this when both computers are in front of you.

1. On the old computer, **quit Coin Heaven** (Cmd + Q on a Mac, close the
   window on Windows). Quitting writes everything into `atlas.db`. Copying while
   the app is open can leave out recent changes.
2. Copy the whole `com.coinheaven.app` folder to a USB stick, an external disk,
   or a cloud drive you trust. The data is encrypted, but `atlas.localkey` (if
   present) opens it, so don't leave a copy with that file somewhere shared.
3. On the new computer, install Coin Heaven (see
   [GETTING-STARTED.md](GETTING-STARTED.md)). **Don't open it yet.** A first
   launch would offer to set up a new, empty database.
4. Put the copied folder at the path in the table above. If a
   `com.coinheaven.app` folder already exists there, rename the old one first
   rather than merging the two.
5. Open Coin Heaven.
   - With a passphrase, it asks for it as usual.
   - With "Open automatically" and `atlas.localkey` copied, it opens straight
     away.
   - If it asks for your twelve words instead, type them. It then works as
     before.
6. Delete the copy on the USB stick or cloud drive once the new computer works.

## Option 2: from your backup folder

Use this when your backups already go to a cloud drive (iCloud Drive, Dropbox,
OneDrive) or an external disk, or when the old computer is somewhere else.

1. On the old computer, open Settings → General → Backups and press **Back up
   now**. Wait for "Backup written".
2. On the new computer, open the backup folder and take the newest pair of
   files. They share the same date and time:

   ```text
   atlas-20261016T090000Z.db.enc
   atlas-20261016T090000Z.keyinfo
   ```

3. Install Coin Heaven but don't open it. Create the data folder from the table
   above if it isn't there.
4. Copy the two files in and rename them:

   ```text
   atlas-20261016T090000Z.db.enc   →   atlas.db
   atlas-20261016T090000Z.keyinfo  →   atlas.keyinfo
   ```

5. Open Coin Heaven and unlock with your passphrase or your twelve words.
   Backups never include `atlas.localkey`, so an "Open automatically" setup
   asks for the twelve words once, then opens by itself again.

## After the move

A few things are kept per computer, not in the database, so set them again:

- **Backup folder.** The old path usually doesn't exist on the new machine.
  Choose a folder in Settings → General → Backups and press Back up now.
- **Language, light or dark theme, and hidden amounts.** These reset to the
  defaults on a new computer.
- **A local AI model.** If the assistant used Ollama, install Ollama and pull
  the same model on the new computer. Hosted AI keys are inside the database and
  come across with it.
- **Disk encryption.** Turn on FileVault (Mac) or BitLocker (Windows) on the new
  computer, especially if you use "Open automatically".

Then check that your numbers look right: the latest transactions, net worth and
a budget or two.

## Clearing the old computer

Once the new computer works, and you have a fresh backup from it:

1. Quit Coin Heaven on the old computer.
2. Delete the `com.coinheaven.app` data folder, then the app itself.
3. Delete any exports you made with Settings → *Export to a folder*. Those
   spreadsheets are not encrypted.
4. If you are selling or giving the computer away, erase it the way Apple or
   Microsoft recommends. That also removes anything left behind.

## If something goes wrong

| What you see | What to check |
|---|---|
| A setup screen offering a new database | The files are not in the right folder or not named exactly `atlas.db` and `atlas.keyinfo`. Quit, fix the names or place, open again. Don't set up a new database on top. |
| "Wrong phrase" or "cannot read" | The `atlas.keyinfo` must be the one that came with that `atlas.db` or backup. Type the twelve words in order, separated by spaces. |
| An error about the database being newer than the app | Install the latest Coin Heaven on the new computer. |
| Recent changes are missing | The app was open when you copied the folder. Copy it again after quitting, or use a fresh backup. |

If you have neither your passphrase nor your twelve words, the data can't be
opened on any computer. Nobody can reset them. Keep the old computer as it is
until you find them.
