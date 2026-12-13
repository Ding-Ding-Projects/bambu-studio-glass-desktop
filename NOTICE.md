# Notice

This project is a port of [Bambu Studio](https://github.com/bambulab/BambuStudio) to a desktop app with an HTML interface and a C++ engine. It is based on the Ding Ding Projects fork of Bambu Studio (https://github.com/Ding-Ding-Projects/BambuStudio).

Bambu Studio is copyright Bambu Lab and is licensed under the GNU Affero General Public License, version 3. Bambu Studio is based on PrusaSlicer by Prusa Research, which is based on Slic3r by Alessandro Ranellucci and the RepRap community.

This project is distributed under the same license, the GNU Affero General Public License, version 3 (see `LICENSE`). The interface styling builds on the Bambu Studio Glass design kit made for the fork.

This project is independent. It is not affiliated with, authorized by, or endorsed by Bambu Lab.

## Door monitor

The door monitor in `door-monitor/` derives from the Printer Door Monitor, https://github.com/Ding-Ding-Projects/printer-door-monitor (version 1.4.0, commit `e610591`), by the same organisation. Its server in `door-monitor/server/src` and its tests in `door-monitor/server/test` were brought over from that project. It uses the `mqtt` package (MIT licence).

## Camera video helper

The desktop app bundles `ffmpeg.exe` from FFmpeg 9.1 (https://ffmpeg.org), as built by Gyan Doshi (https://github.com/GyanD/codexffmpeg, release `9.1`, file `ffmpeg-9.1-essentials_build.zip`, SHA-256 `b9bbbb3acece000cbeec994f856649354e52c773807841e78908374b24d658fd`). It turns the video from X1 and H2 printer cameras into pictures for the Camera card. This build is licensed under the GNU General Public License, version 3; its licence text ships beside it as `engine/ffmpeg/LICENSE-ffmpeg.txt`, and its source is available from https://ffmpeg.org and the build repository above. It runs as a separate program and is not linked into this app.

## Fonts

The app bundles two typefaces in `app/ui/fonts/` (the door monitor serves the same files, and its container image carries a copy of them), each under the SIL Open Font License, version 1.1, with its licence text beside it:

- Inter, copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)
- Manrope, copyright 2019 The Manrope Project Authors (https://github.com/googlefonts/manrope)
