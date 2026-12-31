# BookOrbit for Garmin watches

Downloads audiobooks and podcasts from your BookOrbit server to a Garmin music watch, so you can listen without your phone. It appears as a provider in the watch's own music player.

- Choose from **Up Next**, **Listening** (what you have started) and **Recently added**. To find anything else, add it to Up Next in BookOrbit and it shows up on the watch.
- Positions sync both ways with the web player and the phone apps, whenever the watch syncs: on **Sync now**, and when the watch starts a sync by itself. The most recent listening wins.
- Podcasts work like any other audio in a BookOrbit library. BookOrbit does not subscribe to feeds, so episodes have to be in a library already.

## What you need

- A Garmin watch that plays music, with Connect IQ 3.1 or later. `manifest.xml` lists the supported models.
- Bluetooth headphones paired with the watch.
- A BookOrbit server that includes the `/api/v1/garmin` routes, reachable over **https with a valid certificate**. Garmin refuses plain http and self-signed certificates.
- A BookOrbit API key from **Settings > You > API keys**, with **Read and write** access and the **Download** permission. Give the watch a key of its own, so you can revoke it if the watch is lost.

## Build

Garmin only hands out device files to signed-in accounts, so the app has to be built on your computer.

1. Install the [Connect IQ SDK Manager](https://developer.garmin.com/connect-iq/sdk/), sign in, and download the latest SDK and your watch.
2. Create a developer key once, and keep it out of Git:

   ```bash
   openssl genrsa -out developer_key.pem 4096
   openssl pkcs8 -topk8 -inform PEM -outform DER -in developer_key.pem -out developer_key.der -nocrypt
   ```

3. Build from this folder.

   ```bash
   # One watch, for copying over USB
   monkeyc -f monkey.jungle -d fenix7 -o bin/BookOrbit.prg -y developer_key.der
   # Every watch, for the Connect IQ store (needs the files for all listed devices)
   monkeyc -e -r -f monkey.jungle -o bin/BookOrbit.iq -y developer_key.der
   ```

## Install

**As a beta app (recommended).** Upload the `.iq` file at the [Connect IQ developer dashboard](https://apps.garmin.com/developer/dashboard) and mark it as a beta. Only your account can see it. Install it from the Connect IQ phone app, then enter the server address and API key in the app's settings there.

**Over USB.** Copy `BookOrbit.prg` to `GARMIN/APPS` on the watch. Garmin does not offer phone settings for apps installed this way, so fill in `serverUrl` and `apiKey` in `resources/settings/properties.xml` before you build. The key ends up inside the `.prg`: do not share that file or commit the change.

## Use

1. On the watch, choose BookOrbit in the music player. With nothing downloaded it opens the book lists; after that, they are under **Get more books**.
2. Pick a list and switch on the books you want.
3. Go back and choose **Sync now**. Use Wi-Fi and the charger for anything long.
4. Choose BookOrbit as the music source and pick a book.

Switching a book off removes it at the next sync. An interrupted download carries on where it stopped, and the parts that did arrive can already be played.

## Good to know

- The server converts audio to 64 kbps mono MP3 in 5-minute parts, about 29 MB an hour. The original files are not changed. It needs ffmpeg, which the Docker image includes.
- Resuming starts at the beginning of the current part, so it can repeat up to 5 minutes. **Resume at the exact second** in the settings avoids that, but some watches fail to play audio started that way, so it is off by default.
- Previous and next move by one part.

## Problems

| Message                                | What to do                                                                     |
| -------------------------------------- | ------------------------------------------------------------------------------ |
| The server needs a valid https address | Check that the address opens in a phone browser without a certificate warning. |
| The API key was refused                | The key is wrong, expired or revoked. Create a new one.                        |
| The API key needs read and write...    | Create a key with read and write access and the Download permission.           |
| A book has no known length             | The server could not measure one of its files. Rescan the library.             |
| The watch is full                      | Remove some books here, or music from another provider.                        |
