# React Canvas Integration

The shared `MagicNoteCanvasContent` in `src/shared/magic-notes-contracts.ts` is
the persisted contract. `model.ts` adapts it to the retained PeopleLib paged
canvas core. The core stays in ES modules; the React boundary and model adapter
are TypeScript, with an explicit `canvas-note.d.mts` controller declaration.

## Public API

`MagicCanvasEditor.tsx` exports `MagicCanvasEditor` and its types:

```ts
type MagicCanvasEditorProps = {
  initialContent?: MagicNoteCanvasContent
  onChange(content: MagicNoteCanvasContent): void
  onReady?(content: MagicNoteCanvasContent): void
  onError(message: string): void
  onVisiblePage?(page: number): void
  disabled?: boolean
}

type MagicCanvasEditorHandle = {
  flush(): Promise<MagicNoteCanvasContent>
  focus(): void
  activePage(): Promise<number>
  visiblePage(): number
  visibleArea(): number
  showPage(page: number): Promise<void>
  view(): CanvasView | undefined
  restoreView(view: CanvasView): Promise<void>
  capturePages(pageLimit?: number, includeImages?: boolean, pageStart?: number): Promise<{ pageId: string; dataUrl: string; text?: string }[]>
}
```

`visiblePage()` is the one-based page with the largest on-screen area, clipped by
the window and every overflow ancestor, in continuous layout, and the current page
otherwise. `onVisiblePage` fires when it changes, including on ancestor scrolling.
`showPage()` makes a page current without changing the layout.

`initialContent` is read once. Use a note ID or edit-session key to remount when
opening another note or replacing the entire document. Ordinary parent renders,
callback changes, and `disabled` changes do not recreate the editor. Await
`flush()` before saving, switching notes, or starting analysis. It includes the
current Fabric objects, pending text, queued imports, and flow pagination.

Initialization keeps the core disabled until its first flush completes. `onReady`
reports that normalized document once per mounted instance, before edits are
enabled. Use it as the dirty comparison baseline for the loaded revision; later
`onChange` callbacks and flushes do not advance the baseline. Imperative flush
waits for initialization, and aborted instances cannot report readiness or changes.

`capturePages()` returns page-sized PNG data URLs containing the paper/PDF
background, flow text, and Fabric annotations. It waits for pending edits and
serializes capture with editor operations. The caller owns error handling for
imperative methods; toolbar failures use `onError`. Pass that callback to the
application notification mechanism.

Record navigation uses `MagicCanvasThumbnail` with a short-lived core renderer.
The core controller accepts `capturePages({ firstPageOnly: true, thumbnailWidth: 240 })`
to composite only page zero, including the background, body and annotations.
Visible thumbnails are queued and cached by content identity; they do not leave
full editors mounted in the record list. The React editor's AI capture method
passes the configured page limit (1-8, default 1) before compositing. The core
equivalent is `capturePages({ pageLimit, includeImages })`; it returns only the
current first N pages and their measured Quill flow text. `includeImages: false`
skips PNG compositing and returns empty data URLs for text-only analysis. Omitting
`pageLimit` retains the all-page API for existing export and core callers.

Questions use the same capture API with a one-based `pageStart`, defaulting to 1.
`activePage()` waits for queued navigation and returns the current one-based page
for both editors and read-only viewers. Offset capture uses that absolute page for
the background, Quill text layer and annotations. The core has no 8-page cap;
that preference belongs only to analysis callers. Question budgets and crop
behavior are defined in the [question contract](../../../../docs/features/magic-notes/technical-design.md#note-questions).

The same module exports `createEmptyCanvasContent()` and
`canvasHasContent(content?)`.

`MagicCanvasContent.tsx` exports the read-only viewer:

```ts
type MagicCanvasContentProps = {
  content: MagicNoteCanvasContent
  onError?: (message: string) => void
  onEdit?: () => void
}
```

The viewer supports previous/next page and the same zoom controls as the editor. When `onEdit` is supplied, it displays
an edit action for the workspace to open the editor. Passing content that differs
from the current content reloads the viewer; an equal copy does not. It does not own a modal or persistence.

The viewer mounts its editor, and so loads its PDFs, only within 600px of the visible
area. Three seconds after leaving that range it unmounts, unless it has focus, a region
selection is open, or a handle method is running. The page, layout, zoom and scroll position
come back when it mounts again. Handle methods mount the canvas on demand, so capture and
questions work for records that are off screen. Without `IntersectionObserver` it mounts at once.

## Editing And Assets

- Blank, ruled, grid and dot templates; add/delete pages; PDF pages retain size.
- Pen, highlighter, shapes, whole-object eraser, Fabric selection/move/scale/rotation,
  floating editable text, and JPEG/PNG/GIF/WebP images.
- Quill body text flows across pages. Adding a page in flow mode inserts a page
  break. Deleting a page removes only its break and reflows body text, retaining
  paragraph terminators and their checklist/heading formats. Mid-paragraph
  insertion uses Quill's normal block split; removing the break does not merge
  the resulting paragraphs or discard either paragraph's formatting. Deleting a
  nonempty annotation/PDF page requires a second click within five seconds.
- Undo/redo is per annotation page or Quill body mode, matching PeopleLib.
  Page insertion/deletion and PDF import are not document-wide undo steps.
- File inputs import images and PDFs. PDFs replace a pristine single blank page
  or are inserted after the current page. A busy import cannot be queued twice.
- Image objects persist `assetId`; PDF backgrounds persist `assetId` and
  one-based `pageNumber`. Asset data URLs are stored only in the document's
  `assets` array. No PeopleLib draft tokens, file paths, or resource IPC are used.
- Native PDF text is extracted into each PDF background's `text` field. Scanned
  PDF pages remain renderable without fabricated text or automatic OCR calls.
- PDF export (`canvas-pdf-export.mjs`, pdf-lib loaded on demand) copies imported
  PDF pages as vector pages, keeping their original text layer, and overlays
  flow text and annotations as a transparent 2x (192 dpi) PNG. Template pages,
  and PDF pages whose source cannot be copied (encrypted or malformed), are a
  2x raster composite. Flow text and floating text objects get an invisible
  text layer (non-embedded `STSong-Light`, `UniGB-UTF16-H`) for search and copy;
  its glyph boxes approximate the rendered text.
- Pen input with `pointerType: "pen"` uses `PointerEvent.pressure`
  (`canvas-pressure-brush.mjs`, perfect-freehand) and stores a filled `Path`
  outline with no stroke; recoloring changes its fill and width changes do not
  apply. Mouse, touch and the highlighter keep constant-width strokes. Fabric
  pointer events are enabled for this.
- The eraser removes every object it is dragged across, as one undo step.
  Color-picker drags record one history step on `change`.
- Line, arrow, rectangle and ellipse each have their own toolbar tool
  (`canvas-shapes.mjs`) and are drawn by dragging. The toolbar groups tools as
  select | pen, highlighter, eraser | shapes | text, flow text | image, attachment.
  Shift snaps lines to 45° and makes rectangles/ellipses square or
  circular. Lines and arrows are stroked `Path`s (`canvasKind` `line`/`arrow`,
  open arrow head); closed shapes are `Rect`/`Ellipse` with an optional fill that
  tints the stroke colour at 20% opacity. Shapes use `strokeUniform`, so scaling
  keeps the outline width. One history step per shape; drags under 3px are dropped.
- Draw-and-hold shape recognition (`canvas-shape-recognition.mjs`): a pen stroke
  whose pointer stays within 4px for 450ms before lifting is matched against a
  line (snapped to an axis within 6°), an upright rectangle, an ellipse, or a
  polygon with 3–6 corners (`canvasKind: 'polygon'`, Fabric `Polygon`). The
  closer of the polygon and bounding-box ellipse fits wins if its mean deviation
  is within 6% of the shape's size. Centre-line points come from pointer events,
  because a pressure stroke's `Path` is an outline. The raw stroke is recorded
  first, so undo turns the shape back into ink. The highlighter is not recognised.
- Flow export writes actual numbered/bullet/checked/unchecked marker spans,
  including nested decimal/letter/Roman numbering and list indentation. It does
  not rely on Quill's editor-only pseudo-elements.

### Editor Limits

Import and save have no product quotas for content size or count. Rendering and
format validation still apply as described below.

| Item | Core limit and behavior |
| --- | --- |
| Flow text | No character or byte cap. |
| Flow operations | No operation count cap. |
| Pages | No limit. Automatic flow pages, added pages and imported PDF pages are all kept. |
| Images | No size or count limit. Only the file type (JPEG/PNG/GIF/WebP) and a non-empty file are required. |
| PDF file input | No file size or page count limit. |
| Page dimensions | Positive dimensions at most 3,000 per side, rounded to integers; invalid dimensions fall back to 794 by 1123 defaults per axis. |
| List indent | Integer levels 1 through 8, or omitted for level zero. |

Shared schemas, Main validation and storage apply no content quotas to either
canvas or rich-text notes. Persistence stores decoded assets in files and
hydrates them on read. MIME types, signatures, canonical Base64, declared sizes,
unique IDs and asset references remain validated. Available memory, JavaScript
string/array capacity, Electron serialization, disk space and PDF/rendering
library capacity remain practical limits. Loading and saving still materialize
content and Base64 assets in memory; removing quotas does not make these paths
streaming. The 24 Mi-pixel rendering safeguard, page dimensions, undo history
depth and separate AI request context bounds remain in place.

Vite imports Fabric, perfect-freehand and Quill as modules; pdf-lib loads only
when exporting. PDF.js, its worker URL and
binary asset map load asynchronously only when a PDF is imported or displayed;
opening ordinary notes or template-only canvases does not initialize PDF.js.
Each PDF uses an explicit module Worker, avoiding PDF.js's blob
worker fallback under `file://`. `pdf-assets.mjs` maps PDF.js requests to bundled
CMaps, fonts and WASM rather than a remote service, and decodes inlined binary
assets without a CSP-blocked data URL fetch. `NOTICE.md` records source attribution;
packaging includes the dependency licenses.

`magic-canvas.css` scopes styles to these components and uses application theme
tokens. Paper keeps its real ink colors for consistent export. Narrow viewports
wrap the toolbar and scroll horizontally within the paper viewport. Editors and
saved viewers grow naturally to the current page's displayed height plus their
toolbars and padding; vertical scrolling belongs to the surrounding note stream.
Pagination replaces the current page within the same entry, including its height.

### View Zoom

The `排版` select switches between paged and continuous display. Continuous mode
virtualizes neighboring page previews and retains one live editor. Clicking a
preview activates it; Enter/Space supports keyboard activation. Scrolling does
not change the active editing page. View mode is local to the mounted controller;
it never changes saved content or history. Unlike paged reading, continuous reading
uses a bounded internal viewport. The controller releases offscreen preview canvases.

PDF display backing pixels follow zoom × device pixel ratio, bounded by the
existing 24 Mi-pixel safeguard. A 150 ms coalesced redraw retains the prior image
while rendering; a revision guard rejects late results. Logical CSS dimensions,
annotation coordinates and export/capture dimensions remain independent. The
PDF render cache retains at most four nearby renders and clears on disposal.

Editor and viewer toolbars provide minus/plus (25 percentage points), a current
percentage button that resets to 100%, and Fit width. The range is 25%-300%, with
Fit width enabled on opening. Ctrl/Command + wheel continuously zooms over the paper;
ordinary wheel and Shift horizontal scrolling retain their existing behavior.
Fit width follows the actual viewport's width minus its computed padding, within
the same range. Resizing the window or a workspace column updates it automatically.
Page navigation preserves the selected fixed scale or fit policy. Remounting a
document starts in Fit width mode; the view preference is not persisted. If the
container is initially hidden, fitting takes place when its width becomes available.
Manual zoom or resetting to 100% switches to a fixed scale until Fit width is selected again.

`canvas-note-page` is the displayed-size layout box. Its absolutely positioned
logical-size surface applies one CSS scale to the PDF/template, Fabric and Quill
layers. Fabric's existing client-to-canvas coordinate conversion handles pointer
input; Quill column and selection measurements divide screen coordinates by the
display scale. Page dimensions, object coordinates, flow widths and export
canvases remain logical. Zoom never enters the model, history or `onChange`.
The width observer defers updates to the next animation frame and is disconnected,
with any pending frame cancelled, on destroy. Flow pagination does not reset an
unchanged background bitmap's dimensions, which would clear the rendered PDF.

The UI contract is in [UI-DESIGN.md](../../../../UI-DESIGN.md#137-魔法笔记).

## Lifecycle And Validation

The controller is returned synchronously so React cleanup can immediately abort
an initializing editor. PDF module loading remains inside the queued document
load awaited by `flush()`; after loading modules, an aborted editor cannot start
a Worker. Cleanup cancels Fabric restoration, PDF loading/render
tasks and flow animation frames, disconnects the Quill mutation observer, and
waits for queued work before disposing the canvas. Aborted instances cannot
notify the parent.

Focused tests cover template/asset/model round trips, PDF native text and shared
schema acceptance, resource retention for undo, StrictMode cleanup, asynchronous
flush, and callback/disabled updates without remounting.

The isolated Electron probe additionally exercised real pen/highlighter input,
eraser, selection transforms, floating text, image insertion, undo/redo, page
creation, 100 paragraphs flowing into three pages, PNG capture, read-only
pagination, two-page native-text PDF import, one change callback per import,
PDF download, dark/narrow layout, and six rapid PDF editor remounts. No model
requests were made. The same scenario passed against the Vite production build
loaded through `file://` with the application's unmodified CSP. Workspace saving,
SQLite persistence and AI integration are documented in the
[feature technical design](../../../../docs/features/magic-notes/technical-design.md);
current validation status is in the
[feature progress record](../../../../docs/features/magic-notes/progress.md).

The review regression probe also passed in real Electron against a production
`file://` build: a 20,000-character Chinese body survived flush, excess user input
was reverted, and an oversized API edit rejected flush. Captured PNG and the
exported PDF re-rendered through PDF.js both contained all ten marker regions
(decimal/letter/Roman, bullet, checked/unchecked, nested bullet and restarted
numbering), with identical ink-pixel counts in the corresponding regions.
