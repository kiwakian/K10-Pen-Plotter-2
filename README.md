# K10 Plotter

A local Windows desktop workspace for converting images and SVG outlines into pen movements for a modified EasyThreed K10. The interface uses HTML, CSS and JavaScript inside a native Windows WebView2 window. No account, API or internet connection is required to use it.

## Browser privacy

Image decoding, SVG parsing, tracing and G-code generation run in the browser. Files are read through the File API and in-memory Blob URLs. Exports are generated locally and downloaded to the device. There is no upload endpoint, analytics integration, AI service or cloud file storage.

Closing the image workspace releases its image and worker resources. Use **Clear drawing** to release the current drawing and generated code. Printer command preferences are stored in local browser storage when available. Uploaded files and generated drawings are never stored there.

The page blocks network connections and form submissions with a Content Security Policy. The native host also blocks external web resources. Static hosting still receives ordinary requests for the application assets.

## Static website

Place your logo at `public/logo.png`. The website uses it in the header and as the browser tab icon. A square PNG works best. If it is absent, the header keeps the existing K10 mark.

Run `node scripts/build-site.js` to produce the allowlisted `site-dist` folder. Deploy that folder to any static host. The included `vercel.json` builds it and applies security headers on Vercel. No server functions are required.

To exercise the built site and its headers locally, run `$env:K10_TEST_SITE='1'; node tests/browser-smoke.js` in PowerShell. The test checks for unexpected external requests during import, conversion and export.

## Windows installation

Run **release/K10Plotter-Setup-x64.exe** on 64-bit Windows 10 or 11. Setup installs for the current Windows account, creates a Start menu shortcut and offers a desktop shortcut. The installer includes the Microsoft WebView2 offline runtime installer and installs it if the runtime is missing. Internet access is unnecessary for installation or use.

The application appears in Windows **Installed apps** for removal. Uninstalling leaves the shared WebView2 Runtime and local application settings in place. Close K10 Plotter before updating or uninstalling.

The installer is unsigned. Windows may show a SmartScreen warning.

## Build the installer

On 64-bit Windows with .NET Framework 4.x and Windows PowerShell, run

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\build-installer.ps1
```

The output is `release\K10Plotter-Setup-x64.exe`. Dependencies are cached under `packaging\cache` and the build runs offline after they are available. To fetch the pinned Microsoft WebView2 SDK and the signed offline runtime installer on a new build machine, run

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\build-installer.ps1 -FetchDependencies
```

Run `packaging\Test-Installer.ps1` to verify package contents and launch a hidden native-host smoke test. The test requires an installed WebView2 Runtime. The SDK license and notice are included in the package. Microsoft’s [WebView2 distribution guidance](https://learn.microsoft.com/en-us/microsoft-edge/webview2/concepts/distribution) explains the offline runtime installation.

## Run

For development, open `index.html` in a modern browser. The older **Launch K10 Plotter.cmd** also builds a browser-based development launcher using the installed .NET Framework C# compiler.

To build a distributable folder, run `powershell -NoProfile -ExecutionPolicy Bypass -File .\build.ps1`. Keep the entire `dist` folder together and run `K10Plotter.exe` inside it. Rebuild after changing source files. You can also open `index.html` directly in a modern browser.

## Workflow

1. Import an SVG or drop it on the preview. The included Rosette.svg is a starting example.
2. Set the drawing size and speeds. Width and height are linked to preserve proportions. The drawing is centered on the 100 × 100 mm bed, with the machine origin at the lower left.
3. Set the pen-up and pen-down Z positions for your holder. The initial values are examples and require calibration.
4. Open **Printer Settings** when you want to edit the startup, homing or shutdown commands, motion command or Z speed. The saved profile is used automatically.
5. Inspect the preview and G-code before downloading.

The preview supports mouse-wheel zoom, dragging to pan, grid toggling and fitting the bed. The estimate includes drawing, XY travel and pen lifts, but excludes startup, homing, acceleration and firmware delays.

## Image to SVG

Open **Image to SVG** and choose a PNG, JPG, JPEG or WEBP file. You can also drop an image onto the application. The original and vector previews share zoom and pan controls.

Choose outline tracing for tonal edges, black and white for filled silhouettes, line art for thin lines with small gaps closed, centreline tracing for stroke skeletons, or crosshatch shading for tonal strokes. Adjust threshold, brightness, contrast, detail, smoothing, inversion and background removal. Background removal estimates the border colour and removes connected background regions.

**Export SVG** saves real vector paths. **Use in plotter** sends those paths directly to the existing G-code workspace. Filled silhouettes are plotted along their boundaries. The tracer orders strokes to reduce travel. Very complex images may omit short strokes to fit the plotter limits, as reported in the workspace.

Images are processed locally. Files are limited to 40 MB and 100 megapixels. Tracing uses a working copy up to 1,600 pixels per side and 1.8 megapixels, preserving the original aspect ratio in the SVG. A background worker handles tracing and is cancelled when settings change.

## Printer safety and compatibility

The default profile uses G28 homing, G1 motion and an empty startup block. Its shutdown block is `G91`, `G1 Z5 F180`, `G90`, `G28 X0 Y0` and `M84`, each on its own line. It is **unverified for your particular printer**. Startup commands are emitted first, followed by the configured homing command and then G21 and G90. If your known-good startup already homes, adjust it to avoid duplicate homing. Shutdown commands run after the pen is lifted. Custom blocks are emitted verbatim and can change machine behavior.

Confirm that homing is safe with the pen attached, that the printer accepts the selected commands and feed rates, and that the calibrated Z heights are within the machine's travel. Check the printer's original startup and safety requirements before running any file. Start with a supervised pen-up test using a known safe setup. This application has no direct printer connection and cannot verify firmware behavior or physical clearance.

The printer profile is stored in localStorage when available. Existing customised profiles are retained. Changing pen heights clears the review indicator. The generated filename contains only letters and numbers before the extension for compatibility with the K10's card workflow.

## SVG support

Paths, lines, polylines, polygons, rectangles including rounded corners, circles, ellipses, groups and SVG transforms are supported. Curves are sampled and simplified into linear movements. Each subpath is lifted independently. Optional stroke ordering reduces travel and may reverse strokes.

The plotter traces geometry as centerlines. Fill colors, line widths and paint order do not create filled regions. Convert text, symbols, images, clipping, masks, filters and stylesheet-based effects to paths before import. External resources are never loaded. Geometry must use numeric user units or px. SVGs are limited to 2 MB, 20,000 segments and 3,000 strokes.

## Development

Run `node --test tests/*.test.js` with Node.js 18 or newer for the planner, path parser and tracing tests. On Windows, `node tests/browser-smoke.js` also checks the application in Edge using Node.js 22 or newer. Node.js is not required to run the application.

The K10 manual describes the G-code card workflow and filename restrictions. See the [K10 manual](https://www.manualslib.com/manual/4687363/Easythreed-K10.html?page=8) for reference.
