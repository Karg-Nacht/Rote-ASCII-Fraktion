# Rote ASCII Fraktion

A mountain ridge in Braille, a photograph in True Color, a GIF redrawn frame by frame. Rote ASCII Fraktion is a desktop studio for turning images into text art on Windows and Linux. Compare the original and the result as you adjust the character palette, spacing, and detail. Conversion, previews, project history, and exports stay on your machine.

[English](#get-the-app) · [Русский](#русский) · [Deutsch](#deutsch)

![Rote ASCII Fraktion in dark mode with an alpine photograph rendered as text art](docs/editor.png)

## Get the app

- **Windows x64 and ARM64** — Choose **Setup** to install the app or **Portable** to run it from a writable folder without installation. Each EXE includes both architectures. Portable keeps its settings, presets, and recent projects in the adjacent `Rote ASCII Fraktion Data` folder. Move that folder with the EXE to keep your data. [Latest release](https://github.com/Karg-Nacht/Rote-ASCII-Fraktion/releases/latest)
- **Linux x64** — Download the AppImage and mark it executable. [Latest release](https://github.com/Karg-Nacht/Rote-ASCII-Fraktion/releases/latest)

The Windows executables are unsigned. The release includes SHA-256 checksums.

## Make your first piece

1. Open a PNG, JPEG, WebP, BMP, or GIF. You can also drop files into the window or paste a copied image.
2. Choose a mode under **Parameters → Conversion**, or start with a preset. **Compare** puts the original to the left of a movable divider and the text art to the right.
3. Crop or rotate the source if needed. For GIFs, use the timeline to inspect a frame or play the animation.
4. Click **Copy** to take the text to another app, or choose an export format. **Batch conversion** applies the current conversion settings to a set of images and adds a number when an output filename already exists.

Scroll to zoom, drag to pan, and double-click the canvas to fit the artwork. The canvas also has a fullscreen view. Use **Ctrl+O** to open an image, **Ctrl+S** to open the export menu, **Ctrl+C** to copy, and **Ctrl+Z** or **Ctrl+Shift+Z** to undo or redo settings, presets, crops, and rotations.

The app keeps up to eight recent projects and their source images in your local profile, with a combined limit of 180 MiB. Clear them from **Recent projects**. Your theme, settings, and custom presets are saved separately.

## Conversion modes

| Mode | Character selection |
| --- | --- |
| Classic ASCII | Printable ASCII characters |
| Extended ASCII | ASCII plus a broader set of symbols |
| Unicode | Blocks, lines, and geometric shapes |
| Braille | Eight individually switched dots per character cell |
| ANSI | An extended palette with source colors enabled by default |
| Custom | Your own character palette, with space available for blank cells |
| Hybrid | Adaptive selection from letters, symbols, and geometric shapes |

## Export formats

| Format | Output |
| --- | --- |
| TXT | Plain UTF-8 text |
| ANSI | 24-bit color sequences for compatible terminals |
| PNG | A raster image of the current frame using the selected font and spacing |
| SVG | Scalable text with explicitly positioned glyphs |
| HTML | A self-contained page with the scalable artwork |
| Markdown | A fenced monospace block |
| GIF | An animation with the source frame delays and loop count, or a single frame for a still image |
| JSON | Image metadata followed by a character matrix or the GIF's frame matrices in playback order |

JSON begins with `metadata`. `width` and `height` give the source region in pixels after cropping and rotation. `columns` and `rows` give the size of the character grid.

- **Still image** — `rows[row][column]` contains one glyph per cell, including spaces.
- **GIF** — `frames[frame][row][column]` contains the same grid for every frame, including single-frame GIFs. Use `metadata.frameDurationsMs[frame]` to reproduce the timing. `metadata.fps` gives the average frame rate across the loop for players that require a single rate.

The file size limit is 128 MiB.

**Transparent backdrop** preserves transparency in PNG, SVG, and GIF. The canvas still shows the selected backdrop color behind the art. Choose **Solid background** to include that color in the exported artwork. GIF supports one transparent palette entry and up to 256 colors. TXT, ANSI, and Markdown use the viewing app’s font and line spacing.

## How the conversion works

- **Font metrics** — Canvas measures character advance and line height. The engine uses those measurements and your spacing settings to size the grid against the source image’s aspect ratio. It samples each glyph on a 6 × 8 grid.
- **Detail and contrast** — The tone pass accounts for opacity, gamma, and sharpening. Optional auto contrast stretches the tonal range using the image histogram. Glyph selection compares visual density and directional gradients. Experimental **Shape Matching** also compares the rasterized shape of each candidate with the corresponding area of the image.
- **Dithering** — Ordered dithering uses a 4 × 4 Bayer matrix. Floyd–Steinberg distributes quantization error in a serpentine pattern. In Braille mode, both algorithms work at the dot level.
- **Background processing** — Web Workers handle decoding, conversion, and rendering. The preview worker processes the latest queued changes, and a separate worker handles exports. Electron gives the React interface access to local file dialogs and the clipboard.

Inputs are limited to 80 MiB. The conversion grid is capped at 120,000 cells and 800 rows. PNG exports are capped at 8,192 pixels on their longest side and 20 megapixels overall. GIF exports are capped at 960 pixels on their longest side and 125 MiB. The canvas footer shows the actual grid size.

## Build and test

Use **Node.js 22.12 or newer** and npm. Run these commands from the project root.

```sh
npm ci
npm run dev
npm test
npm run build
npm run test:desktop
```

`npm start` launches the production build. The desktop test needs a graphical session. On Linux, you can run it with `xvfb-run -a npm run test:desktop`. It uses a separate profile and writes screenshots and exports to `test-output/`.

| Platform | Command | Output |
| --- | --- | --- |
| Windows x64 and ARM64 | `npm run dist:win` | Universal Setup and Portable EXEs in `release/` |
| Linux x64 | `npm run dist:linux` | AppImage in `release/` |

GitHub Actions builds both packages and attaches them to the workflow run.

## Credits

The bundled **Alpine Study** example was created for the project with ImageGen. The IBM Plex Mono and Inter font licenses and other third-party notices are in [`notices/`](notices/).

<details>
<summary>ImageGen prompt for Alpine Study</summary>

> Generate a landscape 4:3 grayscale editorial photograph for a desktop ASCII-art converter's built-in sample, no text. A dramatic craggy isolated alpine peak resembling a sharp pyramid, summit slightly left of center, photographed across a valley at dusk. The rock face and diagonal striations have strong light-and-shadow relief, frosty ridges and deep graphite shadow. Soft grain, documentary analog black-and-white photography, clean cloudy gray sky in upper half, cropped dark foothills on lower edges. Composition readable as ASCII with bright ridge highlights. Natural and striking, no border, no watermark.

</details>

## Русский

**Rote ASCII Fraktion** превращает фотографии и анимированные GIF в текстовый арт. Можно выбрать ASCII, Unicode, Брайль или цветной ANSI, сравнить результат с оригиналом, сохранить свой пресет или обработать сразу несколько файлов. Всё работает локально на Windows и Linux. [Скачать Windows Setup, Portable или Linux AppImage](https://github.com/Karg-Nacht/Rote-ASCII-Fraktion/releases/latest)

## Deutsch

**Rote ASCII Fraktion** verwandelt Fotos und animierte GIFs in Textkunst. Du kannst zwischen ASCII, Unicode, Braille und farbigem ANSI wählen, das Ergebnis direkt mit dem Original vergleichen, eigene Voreinstellungen speichern oder mehrere Dateien auf einmal umwandeln. Die Verarbeitung läuft lokal unter Windows und Linux. [Windows Setup, Portable oder Linux-AppImage herunterladen](https://github.com/Karg-Nacht/Rote-ASCII-Fraktion/releases/latest)
