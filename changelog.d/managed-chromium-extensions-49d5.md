### Added

- Optional Chromium engine for Chrome extensions in the built-in browser. The setting is off by
  default, so OpenBot stays light until you turn it on. When it is on, OpenBot downloads Chromium
  into its own app data, loads unpacked extensions, and keeps each browser profile in its own
  Chromium user-data directory. It never uses your personal Chrome profile.

### Fixed

- Chromium download on macOS keeps the safe relative symlinks inside the `.app` and `.framework`
  bundles, so Download Chromium succeeds on Apple Silicon and Intel Macs.
- The managed Chromium engine runs headless and shows pages only inside OpenBot's built-in Browser
  panel. It no longer opens a separate Chrome for Testing window.
- Local managed Chromium tabs stream a live view inside the Browser panel (with mouse and keyboard
  control). They no longer show "This remote host does not support a live browser view."
