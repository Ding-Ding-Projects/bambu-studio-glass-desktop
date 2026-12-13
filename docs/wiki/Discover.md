<!-- Made from the repository by site/wiki.mjs. Change the file it is made from, then run the script. -->

# Find a model and open it in Prepare

Home shows up to five staff picks and five MakerLab tools under Recent files. Choose **More** to see the rest of the loaded category in Discover. Search by model, tool, description or creator. The adjacent pattern button enables the same regular expression controls as other Glass searches. **Open MakerWorld** opens the online catalogue for that category.

## Choose whether to go online

In the desktop edition, local network mode keeps these requests off. Choose **Review network terms** in Discover. **Close without changes** and Escape keep your earlier choice. If the account or profile restricts online content, these controls cannot override it. The account region selects the global or China catalogue. In the hosted edition, choose **Load online content** in Discover. Choose the region there or use **Go offline** to stop displaying results. This choice applies to the current browser. The hosted workspace login does not sign you into Bambu Lab.

Glass requests public picks and tools without passing your Bambu account or workspace session to the catalogue. It stores public results and bounded WebP, JPEG or PNG thumbnails by region on the computer running Glass. Results are reused for six hours. **Refresh** requests new results. If a request fails, the last saved results, when available, appear with their update time. **Retry** requests them again. For animated covers, Glass requests a still image. A thumbnail must fit within 160 KiB. A creator initial takes the place of an oversized portrait. A missing image does not prevent opening a card.

## Review a download

The desktop edition opens official pages in a separate window with no editor bridge. Some web tools, external sign-in pages and nonstandard download links may be unavailable there. Glass accepts direct STL, OBJ and 3MF downloads from supported official addresses up to 128 MiB. Check the name, type, size and source in the review prompt. Cancel discards the staged download. Import opens its geometry in Prepare.

In the hosted edition, select a card to see its details inside Glass. The official website limits embedding, so choose the official link to open a separate browser tab. Download a model there, return to Discover and choose **Import STL or OBJ** or **Import 3MF**. Check the name and size before agreeing to upload it to the workspace host. Hosted uploads are limited to 64 MiB. The same controls can open a file you already have.

A reviewed 3MF opens in its own project tab. Reselecting the same project keeps its existing plates. If the selected project changes while Glass is reading a file, the import stops before replacing any work. Review the geometry on the plate before slicing. Importing does not start a print.

## Verification

Run `node --test app/tests/discover.test.cjs` to check allowed addresses, regional separation, request limits and offline fallback. Live account restrictions require the network service to provide restriction flags. The current native account status does not report age eligibility, so this integration does not establish age-based access enforcement.
