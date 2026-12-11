# Bambu Studio Glass Desktop

A port of Bambu Studio to a desktop app with an HTML interface and a C++ engine.

- **Interface:** HTML and CSS in a desktop window, styled with the Bambu Studio Glass design kit (Material Design 3 with glass surfaces), so the app looks exactly like its design boards.
- **Engine:** a C++ program (`engine/`) that reads models, slices them into layers and reads G-code for the preview. The interface talks to it over standard input and output.
- **Builds:** GitHub Actions builds and tests the engine on Windows and Linux on every push, and packages the Windows app as one portable `.exe`.

## Status

Work in progress. See the sections below as they land.

## License

GNU Affero General Public License, version 3. See `LICENSE` and `NOTICE.md`.
