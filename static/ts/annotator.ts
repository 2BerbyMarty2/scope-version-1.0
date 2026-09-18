// Annotator page: Konva-based bounding box editor (draw, drag, resize, zoom/pan).

import { showToast } from './base.js';

interface Annotation {
    class_id: number;
    x_center: number;
    y_center: number;
    width: number;
    height: number;
}

interface AnnotatorSettings {
    selected_dataset_folder: string;
    export_location: string;
    class_labels: string[];
    image_size: number;
    export_format: string;
    confidence_threshold: number;
    selected_video_path: string;
}

interface AnnotatorData {
    settings: AnnotatorSettings;
    images: string[];
    folderPath: string;
}

declare global {
    // eslint-disable-next-line no-var
    var SCOPE_ANNOTATOR_DATA: AnnotatorData;
    // eslint-disable-next-line no-var
    var cv: any;
    // eslint-disable-next-line no-var
    var Konva: any;

    interface Window {
        selectAnnotationFromList: (idx: number) => void;
        changeAnnotationClass: (idx: number, newClassId: number) => void;
        deleteAnnotation: (idx: number) => void;
    }
}

interface AnnotationsApiResponse {
    annotations?: Annotation[];
}

interface SaveAnnotationsResponse {
    success: boolean;
}

interface AutoDetectResponse {
    success: boolean;
    annotations?: Annotation[];
    error?: string;
}

interface SyncClassesResponse {
    success: boolean;
    class_labels?: string[];
    error?: string;
}

interface SettingsSaveResponse {
    success: boolean;
}

// Configuration from backend
const settings: AnnotatorSettings = SCOPE_ANNOTATOR_DATA.settings;
const images: string[] = SCOPE_ANNOTATOR_DATA.images;
const folderPath: string = SCOPE_ANNOTATOR_DATA.folderPath;
const projectId: string = SCOPE_PROJECT_ID!;

let currentImageIndex = 0;
let selectedClassId = 0;

// Which alternate rendering of the current image is displayed - annotations
// are stored/drawn in native pixel space, independent of which view is shown,
// so switching views never needs to touch the annotation overlay or data.
// Every view other than 'original' is computed client-side with OpenCV.js
// (see computeView/renderCurrentView) from the same original pixels -
// there is no per-view server round-trip.
type ImageView = 'original' | 'edges' | 'grayscale' | 'clahe' | 'brightness' | 'sharpen' | 'threshold' | 'sobel' | 'laplacian';
let currentView: ImageView = 'original';

// Flips true once OpenCV.js's WASM runtime finishes initializing. Any view
// switch requested before that just no-ops until this fires.
let cvReady = false;

// Annotation state
let annotations: Annotation[] = [];

// Selection state - the Konva Transformer is attached to whichever rect
// belongs to this index (see attachTransformerToIndex).
let selectedAnnotationIndex = -1;

// New-box drawing state (mousedown-drag-mouseup on empty stage)
let isDrawing = false;
let drawStartX = 0;
let drawStartY = 0;

// Zoom and Pan state - purely a CSS transform on #zoom-wrapper (translate +
// scale). Konva's own stage stays at 1:1 native-pixel scale always; its
// pointer-position math already accounts for the CSS transform because it
// reads the canvas's real rendered bounding rect, the same way the old
// hand-rolled canvas math did.
let zoomLevel = 1.0;
let panX = 0;
let panY = 0;
let isSpacePressed = false;
let isPanning = false;
let panStartX = 0;
let panStartY = 0;
let panStartOffsetX = 0;
let panStartOffsetY = 0;

// High-visibility neon colors for boxes to ensure clarity of labeling
const colors = ['#30d158', '#0a84ff', '#ff453a', '#ffd60a', '#bf5af2', '#ff9f0a', '#64d2ff'];

// Vertical gap (in stage px, before zoom compensation) between a box's top
// edge and its class-label tag sitting above it.
const LABEL_OFFSET = 14;

function requireEl<T extends HTMLElement>(id: string): T {
    const el = document.getElementById(id);
    if (!el) {
        throw new Error(`Expected element #${id} to exist`);
    }
    return el as T;
}

const container = requireEl<HTMLDivElement>('canvas-container');
const imageLayer = requireEl<HTMLImageElement>('image-layer');
const viewCanvas = requireEl<HTMLCanvasElement>('view-canvas');
const zoomWrapper = requireEl<HTMLDivElement>('zoom-wrapper');

// OpenCV.js sets window.cv synchronously but its WASM runtime finishes
// initializing asynchronously - anything that calls into cv (computeView)
// must wait for this.
if (typeof cv !== 'undefined') {
    cv.onRuntimeInitialized = () => {
        cvReady = true;
        renderCurrentView();
    };
}

// Konva stage - mounted once into #konva-stage (present in the HTML from the
// start), resized to the image's native resolution on every image load.
// Layer order (bottom to top): annotationsLayer (boxes+labels), drawLayer
// (in-progress new-box rect), overlayLayer (the shared Transformer, so its
// handles always render above every box), guidesLayer (crosshair, topmost).
const stage = new Konva.Stage({ container: 'konva-stage', width: 1, height: 1 });
const annotationsLayer = new Konva.Layer();
const drawLayer = new Konva.Layer();
const overlayLayer = new Konva.Layer();
const guidesLayer = new Konva.Layer();
stage.add(annotationsLayer);
stage.add(drawLayer);
stage.add(overlayLayer);
stage.add(guidesLayer);

const transformer = new Konva.Transformer({
    enabledAnchors: ['top-left', 'top-right', 'bottom-left', 'bottom-right'],
    rotateEnabled: false,
    keepRatio: false,
    borderStroke: '#ffffff',
    borderDash: [2, 2],
    anchorStroke: '#000000',
    anchorFill: '#ffffff',
    anchorCornerRadius: 2,
    boundBoxFunc: (oldBox: any, newBox: any) => {
        if (newBox.width < 5 || newBox.height < 5) return oldBox;
        const imgW = imageLayer.naturalWidth;
        const imgH = imageLayer.naturalHeight;
        if (newBox.x < 0 || newBox.y < 0 || newBox.x + newBox.width > imgW || newBox.y + newBox.height > imgH) {
            return oldBox;
        }
        return newBox;
    },
});
overlayLayer.add(transformer);

// DOM Elements
const classListEl = requireEl<HTMLDivElement>('class-list');
const annListEl = requireEl<HTMLDivElement>('annotations-list');
const imageInfoEl = requireEl<HTMLDivElement>('image-info');

// Setup UI and bind events
function initUI(): void {
    if (!images || images.length === 0) {
        imageInfoEl.textContent = 'No images indexed.';
        return;
    }

    rebuildClassButtons();

    requireEl<HTMLButtonElement>('btnPrev').onclick = () => { if (currentImageIndex > 0) loadImg(currentImageIndex - 1); };
    requireEl<HTMLButtonElement>('btnNext').onclick = () => { if (currentImageIndex < images.length - 1) loadImg(currentImageIndex + 1); };
    requireEl<HTMLButtonElement>('btnSave').onclick = saveAnnotations;
    requireEl<HTMLButtonElement>('btnAutoDetect').onclick = () => runAutoDetect(null);
    requireEl<HTMLButtonElement>('btnSyncClasses').onclick = handleSyncClasses;
    requireEl<HTMLButtonElement>('btnAddClass').onclick = handleAddClassClick;
    requireEl<HTMLInputElement>('new-class-input').addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'Enter') handleAddClassClick();
    });

    // Zoom toolbar bindings
    requireEl<HTMLButtonElement>('btnZoomIn').onclick = () => zoom(0.15);
    requireEl<HTMLButtonElement>('btnZoomOut').onclick = () => zoom(-0.15);
    requireEl<HTMLButtonElement>('btnZoomReset').onclick = resetZoom;

    // View-switcher tabs (Original + OpenCV.js-computed filters)
    document.querySelectorAll<HTMLButtonElement>('#view-tabs .view-tab').forEach((btn) => {
        btn.addEventListener('click', () => switchView(btn.dataset.view as ImageView));
    });

    // image-layer now always holds the original image - view switching no
    // longer touches its src (see renderCurrentView) - so 'load' only ever
    // fires for a real index change and always needs full stage/zoom setup.
    imageLayer.addEventListener('load', () => {
        onFullImageLoad();
    });

    imageLayer.addEventListener('error', () => {
        showToast(`Failed to load image: ${images[currentImageIndex]}`, true);
    });

    // Stage events - drawing new boxes, spacebar panning, and the crosshair.
    // Selection/dragging/resizing of existing boxes is handled per-shape in
    // renderAnnotations() and the Transformer's own event listeners below -
    // Konva does that hit-testing natively, no manual geometry needed here.
    stage.on('mousedown', onStageMouseDown);
    stage.on('mousemove', onStageMouseMove);
    stage.on('mouseup', onStageMouseUp);
    stage.on('mouseleave', onStageMouseLeave);

    transformer.on('transform', onTransformerTransform);
    transformer.on('transformend', onTransformerTransformEnd);

    window.addEventListener('resize', () => {
        resetZoom();
    });

    // Keyboard space press tracking for panning. While held, every shape's
    // listening is turned off so a click-drag anywhere always pans instead
    // of dragging/resizing/drawing a box - mirrors the old behavior where
    // space always took priority over box interaction regardless of what
    // was under the cursor.
    document.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.code === 'Space') {
            const active = document.activeElement;
            if (active && (active.id === 'new-class-input' || active.tagName === 'INPUT')) {
                return; // Ignore spacebar keydown when typing class tag names
            }
            if (!isSpacePressed) {
                isSpacePressed = true;
                annotationsLayer.listening(false);
                stage.container().style.cursor = 'grab';
            }
            e.preventDefault();
        }
    });

    document.addEventListener('keyup', (e: KeyboardEvent) => {
        if (e.code === 'Space') {
            isSpacePressed = false;
            isPanning = false;
            annotationsLayer.listening(true);
            stage.container().style.cursor = 'crosshair';
        }
    });

    // Global keydown bindings to support Delete/Backspace keyboard deletions
    document.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'Delete' || e.key === 'Backspace') {
            const active = document.activeElement;
            if (active && active.id === 'new-class-input') {
                return; // Prevent key triggers when typing on on-the-fly class inputs
            }
            // Backspace outside a text input is the browser's "navigate back"
            // shortcut - without this the whole editor session would be lost.
            e.preventDefault();
            if (selectedAnnotationIndex !== -1) {
                window.deleteAnnotation(selectedAnnotationIndex);
            }
        }
    });

    loadImg(0);
}

// Rebuilds class selection buttons in the sidebar on setup or update
function rebuildClassButtons(): void {
    classListEl.innerHTML = '';
    settings.class_labels.forEach((lbl, idx) => {
        const btn = document.createElement('button');
        btn.className = `class-btn ${idx === selectedClassId ? 'active' : ''}`;
        btn.innerHTML = `<span style="display:inline-block; width: 8px; height: 8px; border-radius: 50%; background: ${colors[idx % colors.length]}; margin-right: 8px;"></span>${idx}: ${lbl}`;
        btn.onclick = () => {
            selectedClassId = idx;
            document.querySelectorAll('.class-btn').forEach((b) => b.classList.remove('active'));
            btn.classList.add('active');
            // Which boxes are draggable/listening depends on selectedClassId -
            // rebuild so the new active class becomes interactive.
            renderAnnotations();
        };
        classListEl.appendChild(btn);
    });
}

// Event handler triggered by sidebar Add Class elements
function handleAddClassClick(): void {
    const input = requireEl<HTMLInputElement>('new-class-input');
    const val = input.value.trim();
    if (val) {
        addClassOnTheFly(val);
        input.value = '';
    }
}

// Saves a partial settings update without clobbering unrelated keys: reads
// the project's current full record, merges the patch in, and writes it back -
// the settings POST overwrites the whole record with whatever body it gets.
async function patchSettings(patch: Record<string, unknown>): Promise<boolean> {
    try {
        const current = await (await fetch(`/api/project/${projectId}/settings/`)).json();
        Object.assign(current, patch);
        const res = await fetch(`/api/project/${projectId}/settings/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(current),
        });
        const data: SettingsSaveResponse = await res.json();
        return !!data.success;
    } catch (e) {
        return false;
    }
}

// Fires background AJAX to persist new categories dynamically in settings.json
async function addClassOnTheFly(newLabelName: string): Promise<void> {
    if (!newLabelName) return;
    if (settings.class_labels.includes(newLabelName)) {
        showToast('Class label already exists', true);
        return;
    }

    settings.class_labels.push(newLabelName);

    const success = await patchSettings({ class_labels: settings.class_labels });
    if (success) {
        showToast(`Added class "${newLabelName}"`);
        rebuildClassButtons();
        updateAnnotationsList(); // Redraw select lists to show new option
    } else {
        showToast('Failed to save class', true);
        settings.class_labels.pop(); // Revert
    }
}

// Wires the "Class Labels (comma-separated)" editor: lets the user rewrite,
// reorder, or remove labels in bulk, unlike the one-at-a-time Add Class row.
function setupClassLabelsEditor(): void {
    const btn = document.getElementById('btnSaveClassLabels') as HTMLButtonElement | null;
    const input = document.getElementById('class-labels-input') as HTMLInputElement | null;
    if (!btn || !input) return;

    btn.addEventListener('click', async () => {
        const labels = input.value.split(',').map((s) => s.trim()).filter((s) => s.length > 0);
        if (labels.length === 0) {
            showToast('At least one class label is required', true);
            return;
        }

        btn.disabled = true;
        const success = await patchSettings({ class_labels: labels });
        btn.disabled = false;

        if (success) {
            settings.class_labels = labels;
            input.value = labels.join(', ');
            rebuildClassButtons();
            updateAnnotationsList();
            showToast('Class labels updated');
        } else {
            showToast('Failed to save class labels', true);
        }
    });
}

// Wires Browse/Clear for the export-location path item - reuses the
// pick-only endpoint and saves via patchSettings, updating the pill text in
// place (no page reload needed - export location doesn't affect what's
// currently loaded in the canvas).
function setupExportLocationBrowser(): void {
    const browseBtn = document.getElementById('btnBrowseExportLocation') as HTMLButtonElement | null;
    const clearBtn = document.getElementById('btnClearExportLocation') as HTMLButtonElement | null;
    const valueEl = document.getElementById('export-location-value') as HTMLSpanElement | null;
    if (!browseBtn || !clearBtn || !valueEl) return;

    function renderValue(path: string): void {
        const display = path || (folderPath ? `${folderPath}/export` : 'No dataset folder configured');
        valueEl!.textContent = display;
        valueEl!.title = display;
        valueEl!.classList.toggle('path-empty', !path);
    }

    async function save(path: string): Promise<void> {
        const success = await patchSettings({ export_location: path });
        if (success) {
            settings.export_location = path;
            renderValue(path);
            showToast(path ? 'Export location updated' : 'Export location cleared');
        } else {
            showToast('Failed to save export location', true);
        }
    }

    browseBtn.addEventListener('click', async () => {
        browseBtn.disabled = true;
        try {
            const res = await fetch('/api/pick_folder/', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ initial_dir: settings.export_location || folderPath || undefined }),
            });
            const data = await res.json();
            if (data.success && data.path) {
                await save(data.path);
            } else if (!data.canceled) {
                showToast(data.error || 'Could not open folder picker', true);
            }
        } catch (e) {
            showToast('Network error opening folder picker', true);
        } finally {
            browseBtn.disabled = false;
        }
    });

    clearBtn.addEventListener('click', () => save(''));
}

// Builds the image_serve URL for a filename - always the original file now;
// alternate views are computed client-side from it (see computeView).
function imageUrlFor(filename: string): string {
    return `/api/image_serve/?f=${encodeURIComponent(filename)}`;
}

// Loads an image into the canvas layer by its array index
async function loadImg(index: number): Promise<void> {
    if (index < 0 || index >= images.length) return;
    currentImageIndex = index;
    // currentView is intentionally left as-is: the selected filter carries
    // over to the next image instead of resetting.

    const filename = images[index];
    imageInfoEl.textContent = `[${index + 1} / ${images.length}]`;

    requireEl<HTMLButtonElement>('btnPrev').disabled = index === 0;
    requireEl<HTMLButtonElement>('btnNext').disabled = index === images.length - 1;

    imageLayer.src = imageUrlFor(filename);
}

// Runs once per image load (on index change) - sets up stage/zoom geometry,
// fetches annotations, and re-applies whichever view tab is selected.
function onFullImageLoad(): void {
    const filename = images[currentImageIndex];

    // Render zoom wrapper and Konva stage at original high-resolution
    const imgW = imageLayer.naturalWidth;
    const imgH = imageLayer.naturalHeight;

    zoomWrapper.style.width = `${imgW}px`;
    zoomWrapper.style.height = `${imgH}px`;
    stage.width(imgW);
    stage.height(imgH);

    // Deselect - the previous image's selection has no meaning here.
    selectedAnnotationIndex = -1;
    transformer.nodes([]);

    // Reset and fit image layout completely on load
    setTimeout(() => {
        resetZoom();
    }, 60);

    loadAnnotations(filename);
    renderCurrentView();

    // Dynamic metadata panel rendering
    const metaName = requireEl<HTMLElement>('meta-name');
    metaName.textContent = filename;
    metaName.title = filename;
    requireEl<HTMLElement>('meta-index').textContent = `${currentImageIndex + 1} / ${images.length}`;
    requireEl<HTMLElement>('meta-resolution').textContent = `${imgW} x ${imgH} px`;
}

// Swaps the displayed rendering of the current image without touching zoom,
// pan, or annotation state.
function switchView(view: ImageView): void {
    if (!view || view === currentView) return;
    currentView = view;
    updateViewTabsUI();
    renderCurrentView();
}

// Shows the plain original image, or computes the selected filter with
// OpenCV.js onto view-canvas and shows that instead. Safe to call any time
// (image not loaded yet, OpenCV not ready yet) - it just no-ops until both
// are true, and gets called again from wherever that state changes.
function renderCurrentView(): void {
    if (currentView === 'original') {
        viewCanvas.style.display = 'none';
        imageLayer.style.display = 'block';
        return;
    }
    if (!cvReady || !imageLayer.complete || !imageLayer.naturalWidth) {
        return;
    }

    const result = computeView(currentView);
    cv.imshow(viewCanvas, result);
    result.delete();

    imageLayer.style.display = 'none';
    viewCanvas.style.display = 'block';
    updateAnnotationsList(); // pixel content changed - refresh crop thumbnails
}

// Computes one alternate rendering of the current image with OpenCV.js.
// Reads pixels straight from imageLayer (always the original), so it never
// compounds across repeated view switches. Every intermediate Mat is tracked
// and deleted before returning - only the returned result is left for the
// caller to delete after cv.imshow.
function computeView(view: ImageView): any {
    const src = cv.imread(imageLayer);
    const mats: any[] = [src];
    const track = (m: any): any => { mats.push(m); return m; };

    let result: any;
    switch (view) {
        case 'grayscale': {
            const gray = new cv.Mat();
            cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
            result = gray;
            break;
        }
        case 'edges': {
            const gray = track(new cv.Mat());
            cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
            const edges = new cv.Mat();
            cv.Canny(gray, edges, 100, 200);
            result = edges;
            break;
        }
        case 'clahe': {
            const rgb = track(new cv.Mat());
            cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
            const lab = track(new cv.Mat());
            cv.cvtColor(rgb, lab, cv.COLOR_RGB2Lab);
            const planes = track(new cv.MatVector());
            cv.split(lab, planes);
            const l = track(planes.get(0));
            const a = track(planes.get(1));
            const b = track(planes.get(2));
            const lEq = track(new cv.Mat());
            const clahe = new cv.CLAHE(3.0, new cv.Size(8, 8));
            clahe.apply(l, lEq);
            clahe.delete();
            const merged = track(new cv.MatVector());
            merged.push_back(lEq);
            merged.push_back(a);
            merged.push_back(b);
            const labEq = track(new cv.Mat());
            cv.merge(merged, labEq);
            const rgbOut = new cv.Mat();
            cv.cvtColor(labEq, rgbOut, cv.COLOR_Lab2RGB);
            result = rgbOut;
            break;
        }
        case 'brightness': {
            const bright = new cv.Mat();
            cv.convertScaleAbs(src, bright, 1, 60);
            result = bright;
            break;
        }
        case 'sharpen': {
            const kernel = track(cv.matFromArray(3, 3, cv.CV_32F, [0, -1, 0, -1, 5, -1, 0, -1, 0]));
            const sharpened = new cv.Mat();
            cv.filter2D(src, sharpened, cv.CV_8U, kernel);
            result = sharpened;
            break;
        }
        case 'threshold': {
            const gray = track(new cv.Mat());
            cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
            const thresh = new cv.Mat();
            cv.threshold(gray, thresh, 0, 255, cv.THRESH_BINARY | cv.THRESH_OTSU);
            result = thresh;
            break;
        }
        case 'sobel': {
            const gray = track(new cv.Mat());
            cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
            const gradX = track(new cv.Mat());
            const gradY = track(new cv.Mat());
            cv.Sobel(gray, gradX, cv.CV_16S, 1, 0);
            cv.Sobel(gray, gradY, cv.CV_16S, 0, 1);
            const absX = track(new cv.Mat());
            const absY = track(new cv.Mat());
            cv.convertScaleAbs(gradX, absX);
            cv.convertScaleAbs(gradY, absY);
            const combined = new cv.Mat();
            cv.addWeighted(absX, 0.5, absY, 0.5, 0, combined);
            result = combined;
            break;
        }
        case 'laplacian': {
            const gray = track(new cv.Mat());
            cv.cvtColor(src, gray, cv.COLOR_RGBA2GRAY);
            const lap = track(new cv.Mat());
            cv.Laplacian(gray, lap, cv.CV_16S);
            const abs = new cv.Mat();
            cv.convertScaleAbs(lap, abs);
            result = abs;
            break;
        }
        default:
            result = src.clone();
    }

    mats.forEach((m) => m.delete());
    return result;
}

function updateViewTabsUI(): void {
    document.querySelectorAll<HTMLButtonElement>('#view-tabs .view-tab').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.view === currentView);
    });
}

// Fetches existing annotations for the loaded image from the backend
async function loadAnnotations(filename: string): Promise<void> {
    annotations = [];
    try {
        const res = await fetch(`/api/project/${projectId}/annotations/?f=${encodeURIComponent(filename)}`);
        if (res.ok) {
            const data: AnnotationsApiResponse = await res.json();
            annotations = data.annotations || [];
        }
    } catch (e) {
        console.error(e);
    }
    updateAnnotationsList();
    renderAnnotations();

    // Auto-annotate if no annotations are loaded and auto-annotate is checked
    if (annotations.length === 0 && requireEl<HTMLInputElement>('chkAutoAnnotateOnLoad').checked) {
        await runAutoDetect(filename);
    }
}

// Sends annotations array to the backend to write .txt file
async function saveAnnotations(): Promise<void> {
    const filename = images[currentImageIndex];
    const btn = requireEl<HTMLButtonElement>('btnSave');
    btn.textContent = 'Saving Annotations...';
    btn.disabled = true;
    try {
        const res = await fetch(`/api/project/${projectId}/annotations/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ f: filename, annotations }),
        });
        const data: SaveAnnotationsResponse = await res.json();
        if (data.success) {
            showToast('Annotations saved successfully');
        } else {
            showToast('Failed to save', true);
        }
    } catch (e) {
        showToast('Network error', true);
    } finally {
        btn.textContent = 'Save Annotations';
        btn.disabled = false;
    }
}

// --- Stage-level interaction: drawing new boxes + spacebar panning ---
// Selecting/dragging/resizing *existing* boxes is handled entirely by Konva
// itself (native dragging + the shared Transformer) via the per-shape event
// listeners wired in renderAnnotations() - none of that hit-testing is done
// here by hand anymore.

function onStageMouseDown(e: any): void {
    if (isSpacePressed) {
        isPanning = true;
        stage.container().style.cursor = 'grabbing';
        panStartX = e.evt.clientX;
        panStartY = e.evt.clientY;
        panStartOffsetX = panX;
        panStartOffsetY = panY;
        return;
    }

    // Only start drawing a new box when the empty stage background was
    // clicked - clicking an existing box is handled by that shape's own
    // mousedown listener (set up in renderAnnotations), which also stops
    // this event from being treated as "empty background" via cancelBubble.
    if (e.target !== stage) return;

    selectedAnnotationIndex = -1;
    transformer.nodes([]);
    overlayLayer.batchDraw();
    updateAnnotationsList();

    const pos = stage.getPointerPosition();
    drawStartX = pos.x;
    drawStartY = pos.y;
    isDrawing = true;

    const drawRect = new Konva.Rect({
        x: drawStartX,
        y: drawStartY,
        width: 0,
        height: 0,
        stroke: colors[selectedClassId % colors.length],
        strokeWidth: strokeWidthForZoom(),
        fill: colors[selectedClassId % colors.length] + '22',
        listening: false,
        name: 'draw-rect',
    });
    drawLayer.add(drawRect);
    drawLayer.batchDraw();
}

function onStageMouseMove(e: any): void {
    const pos = stage.getPointerPosition();
    if (!pos) return;

    updateCrosshair(pos.x, pos.y);

    if (isPanning) {
        const dx = e.evt.clientX - panStartX;
        const dy = e.evt.clientY - panStartY;
        panX = panStartOffsetX + dx;
        panY = panStartOffsetY + dy;
        updateZoomTransform();
        return;
    }

    if (isDrawing) {
        const drawRect = drawLayer.findOne('.draw-rect');
        if (drawRect) {
            drawRect.width(pos.x - drawStartX);
            drawRect.height(pos.y - drawStartY);
            drawLayer.batchDraw();
        }
    }
}

function onStageMouseUp(): void {
    if (isPanning) {
        isPanning = false;
        stage.container().style.cursor = isSpacePressed ? 'grab' : 'crosshair';
        return;
    }

    if (!isDrawing) return;
    isDrawing = false;

    const drawRect = drawLayer.findOne('.draw-rect');
    drawLayer.destroyChildren();
    drawLayer.batchDraw();
    if (!drawRect) return;

    let x = drawRect.x();
    let y = drawRect.y();
    let w = drawRect.width();
    let h = drawRect.height();

    if (w < 0) { x += w; w = Math.abs(w); }
    if (h < 0) { y += h; h = Math.abs(h); }

    if (w <= 5 || h <= 5) return; // Too small - treat as an accidental click, not a box.

    const imgW = imageLayer.naturalWidth;
    const imgH = imageLayer.naturalHeight;

    const newIndex = annotations.push({
        class_id: selectedClassId,
        x_center: (x + w / 2) / imgW,
        y_center: (y + h / 2) / imgH,
        width: w / imgW,
        height: h / imgH,
    }) - 1;

    selectedAnnotationIndex = newIndex; // Auto-select newly created box
    renderAnnotations();
    updateAnnotationsList();
}

function onStageMouseLeave(): void {
    guidesLayer.destroyChildren();
    guidesLayer.batchDraw();
    onStageMouseUp(); // Finish any in-progress draw/pan gracefully.
}

function updateCrosshair(x: number, y: number): void {
    guidesLayer.destroyChildren();
    const dash = [4 / zoomLevel, 4 / zoomLevel];
    const strokeWidth = 1 / zoomLevel;
    const stroke = 'rgba(255, 255, 255, 0.22)';

    guidesLayer.add(new Konva.Line({ points: [0, y, stage.width(), y], stroke, strokeWidth, dash, listening: false }));
    guidesLayer.add(new Konva.Line({ points: [x, 0, x, stage.height()], stroke, strokeWidth, dash, listening: false }));
    guidesLayer.batchDraw();
}

// Compensates stroke/handle sizes for the CSS zoom transform on
// zoom-wrapper, so lines/handles stay a constant visual (screen-pixel) size
// instead of shrinking to invisibility when zoomed out or ballooning when
// zoomed in - the same problem the old hand-rolled canvas code solved with
// its own `/ zoomLevel` divisions.
function strokeWidthForZoom(): number {
    return 1.5 / zoomLevel;
}

// Clears and rebuilds every annotation's Rect + label from the `annotations`
// array. Called after any change to that array's contents/order (load, add,
// delete, class reassignment) and after a drag/resize commits, plus whenever
// zoom or the active class filter changes (both affect how shapes should be
// styled/interactive). Never call this from inside a shape's own
// mousedown/dragstart/transform handler - it would destroy the very shape
// being interacted with mid-gesture.
function renderAnnotations(): void {
    annotationsLayer.destroyChildren();

    const imgW = imageLayer.naturalWidth;
    const imgH = imageLayer.naturalHeight;
    const strokeWidth = strokeWidthForZoom();
    const fontSize = 10 / zoomLevel;
    const labelOffset = LABEL_OFFSET / zoomLevel;

    let selectedRect: any = null;

    annotations.forEach((ann, idx) => {
        const w = ann.width * imgW;
        const h = ann.height * imgH;
        const x = ann.x_center * imgW - w / 2;
        const y = ann.y_center * imgH - h / 2;
        const color = colors[ann.class_id % colors.length];
        const isActive = ann.class_id === selectedClassId || idx === selectedAnnotationIndex;

        const rect = new Konva.Rect({
            x, y, width: w, height: h,
            stroke: color,
            strokeWidth,
            draggable: isActive,
            listening: isActive,
            dragBoundFunc(this: any, pos: { x: number; y: number }) {
                return {
                    x: Math.max(0, Math.min(imgW - this.width(), pos.x)),
                    y: Math.max(0, Math.min(imgH - this.height(), pos.y)),
                };
            },
        });

        const label = new Konva.Label({ x, y: y - labelOffset, listening: false });
        label.add(new Konva.Tag({ fill: color }));
        const labelText = settings.class_labels[ann.class_id] || String(ann.class_id);
        label.add(new Konva.Text({
            text: labelText,
            fontSize,
            fontStyle: 'bold',
            fontFamily: 'Inter, sans-serif',
            fill: '#000000',
            padding: 4 / zoomLevel,
        }));

        rect.setAttr('labelNode', label);

        rect.on('mousedown', (e: any) => {
            e.cancelBubble = true;
            selectedAnnotationIndex = idx;
            attachTransformerTo(rect);
            updateAnnotationsList();
        });
        rect.on('dragmove', () => {
            label.position({ x: rect.x(), y: rect.y() - labelOffset });
            annotationsLayer.batchDraw();
        });
        rect.on('dragend', () => {
            ann.x_center = (rect.x() + rect.width() / 2) / imgW;
            ann.y_center = (rect.y() + rect.height() / 2) / imgH;
            renderAnnotations();
            updateAnnotationsList();
        });
        rect.on('mouseenter', () => { if (!isSpacePressed) stage.container().style.cursor = 'move'; });
        rect.on('mouseleave', () => { if (!isSpacePressed) stage.container().style.cursor = 'crosshair'; });

        annotationsLayer.add(rect);
        annotationsLayer.add(label);

        if (idx === selectedAnnotationIndex) selectedRect = rect;
    });

    annotationsLayer.batchDraw();

    transformer.anchorSize(8 / zoomLevel);
    transformer.borderStrokeWidth(1 / zoomLevel);
    transformer.nodes(selectedRect ? [selectedRect] : []);
    overlayLayer.batchDraw();
}

function attachTransformerTo(rect: any): void {
    transformer.nodes([rect]);
    overlayLayer.batchDraw();
}

// Standard Konva resize pattern: during a transform, the Transformer scales
// the node (scaleX/scaleY) rather than changing width/height directly.
function onTransformerTransform(): void {
    const rect = transformer.nodes()[0];
    if (!rect) return;
    // Track the label live during resize (top-left corner may move when
    // resizing from the top or left anchors, not just bottom/right).
    const label = rect.getAttr('labelNode');
    if (label) {
        label.position({ x: rect.x(), y: rect.y() - LABEL_OFFSET / zoomLevel });
        annotationsLayer.batchDraw();
    }
}

function onTransformerTransformEnd(): void {
    const rect = transformer.nodes()[0];
    if (!rect || selectedAnnotationIndex === -1) return;
    const ann = annotations[selectedAnnotationIndex];
    if (!ann) return;

    const scaleX = rect.scaleX();
    const scaleY = rect.scaleY();
    const newWidth = Math.max(5, rect.width() * scaleX);
    const newHeight = Math.max(5, rect.height() * scaleY);
    rect.scaleX(1);
    rect.scaleY(1);

    const imgW = imageLayer.naturalWidth;
    const imgH = imageLayer.naturalHeight;
    ann.x_center = (rect.x() + newWidth / 2) / imgW;
    ann.y_center = (rect.y() + newHeight / 2) / imgH;
    ann.width = newWidth / imgW;
    ann.height = newHeight / imgH;

    renderAnnotations();
    updateAnnotationsList();
}

function updateAnnotationsList(): void {
    annListEl.innerHTML = '';
    annotations.forEach((ann, idx) => {
        const div = document.createElement('div');
        div.className = 'annotation-item';

        // Highlight selected annotation list item borders cleanly!
        if (idx === selectedAnnotationIndex) {
            div.style.borderColor = 'var(--primary-color)';
            div.style.background = 'var(--surface-accent)';
        }

        // Build options for class selector dropdown
        let optionsHtml = '';
        settings.class_labels.forEach((lbl, classIdx) => {
            optionsHtml += `<option value="${classIdx}" ${classIdx === ann.class_id ? 'selected' : ''}>${classIdx}: ${lbl}</option>`;
        });

        const label = settings.class_labels[ann.class_id] || String(ann.class_id);
        div.innerHTML = `
            <div class="flex items-center" style="gap: 8px; flex: 1; min-width: 0; cursor: pointer;" onclick="selectAnnotationFromList(${idx}); event.stopPropagation();">
                <img class="annotation-thumb" src="${cropDataUrl(ann)}" alt="${label}">
                <span style="display:inline-block; width: 6px; height: 6px; border-radius: 50%; background: ${colors[ann.class_id % colors.length]}; flex-shrink: 0;"></span>
                <select onchange="changeAnnotationClass(${idx}, parseInt(this.value)); event.stopPropagation();" style="background: transparent; color: var(--text-main); border: 1px solid var(--border-color); border-radius: 6px; font-family: inherit; font-size: 0.75rem; padding: 2px 4px; cursor: pointer; max-width: 150px; outline: none; width: 100%; transition: border-color var(--transition-quick);">
                    ${optionsHtml}
                </select>
            </div>
            <span class="delete-btn" onclick="deleteAnnotation(${idx}); event.stopPropagation();" style="margin-left: 8px;">&times;</span>
        `;
        annListEl.appendChild(div);
    });

    // Update dynamic boxes objects count inside sidebar metadata panel
    const objCountEl = document.getElementById('meta-objects');
    if (objCountEl) {
        objCountEl.textContent = String(annotations.length);
    }
}

// Crops a single annotation's region out of the currently displayed image
// (whichever view tab is active) into a small offscreen canvas, returning it
// as a data URL thumbnail for the Annotations list row. That list already
// scrolls vertically and lives in the sidebar - a separate CSS Grid column
// from the canvas - so unlike a strip below the canvas, populating it can
// never resize the canvas viewport.
function cropDataUrl(ann: Annotation): string {
    const imgW = imageLayer.naturalWidth;
    const imgH = imageLayer.naturalHeight;
    if (!imgW || !imgH) return '';

    const w = Math.max(1, Math.round(ann.width * imgW));
    const h = Math.max(1, Math.round(ann.height * imgH));
    const x = Math.round(ann.x_center * imgW - w / 2);
    const y = Math.round(ann.y_center * imgH - h / 2);

    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const offCtx = off.getContext('2d');
    if (!offCtx) return '';

    const source: CanvasImageSource = currentView === 'original' ? imageLayer : viewCanvas;
    offCtx.drawImage(source, x, y, w, h, 0, 0, w, h);
    return off.toDataURL('image/jpeg', 0.85);
}

window.selectAnnotationFromList = function (idx: number): void {
    selectedAnnotationIndex = idx;
    renderAnnotations();
    updateAnnotationsList();
};

window.changeAnnotationClass = function (idx: number, newClassId: number): void {
    if (annotations[idx]) {
        annotations[idx].class_id = newClassId;
        renderAnnotations();
        updateAnnotationsList();
    }
};

window.deleteAnnotation = function (idx: number): void {
    annotations.splice(idx, 1);
    if (selectedAnnotationIndex === idx) {
        selectedAnnotationIndex = -1;
    } else if (selectedAnnotationIndex > idx) {
        selectedAnnotationIndex -= 1;
    }
    renderAnnotations();
    updateAnnotationsList();
};

// Runs YOLO auto-detection on the current image
async function runAutoDetect(targetFilename: string | null): Promise<void> {
    if (!images || images.length === 0) return;
    const filename = targetFilename || images[currentImageIndex];

    // Safety check to ensure we are still targeting the current image (handles race conditions)
    if (filename !== images[currentImageIndex]) return;

    const btn = requireEl<HTMLButtonElement>('btnAutoDetect');

    // Keep original content to restore cleanly
    const origContent = btn.innerHTML;
    btn.innerHTML = `<span class="spinner" style="display:inline-block; width: 12px; height: 12px; border: 2px solid var(--text-main); border-radius:50%; border-top-color:transparent; animation: spin 0.8s linear infinite; margin-right: 8px;"></span>Detecting...`;
    btn.disabled = true;

    try {
        const res = await fetch(`/api/project/${projectId}/auto_detect/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ f: filename }),
        });
        const data: AutoDetectResponse = await res.json();

        // Only update annotations if the user is still on the same image!
        if (filename === images[currentImageIndex]) {
            if (data.success) {
                annotations = data.annotations || [];
                selectedAnnotationIndex = -1;
                renderAnnotations();
                updateAnnotationsList();
                showToast(`YOLO detected ${annotations.length} objects`);
            } else {
                showToast(data.error || 'Auto-detection failed', true);
            }
        }
    } catch (e) {
        showToast('Network error during auto-detection', true);
    } finally {
        btn.innerHTML = origContent;
        btn.disabled = false;
    }
}

// Sync classes from model
async function handleSyncClasses(): Promise<void> {
    const btn = requireEl<HTMLButtonElement>('btnSyncClasses');
    const origContent = btn.innerHTML;
    btn.innerHTML = 'Syncing...';
    btn.disabled = true;

    try {
        const res = await fetch(`/api/project/${projectId}/sync_model_classes/`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
        });
        const data: SyncClassesResponse = await res.json();
        if (data.success && data.class_labels) {
            settings.class_labels = data.class_labels;
            rebuildClassButtons();
            updateAnnotationsList();
            showToast('Classes synced with YOLO model successfully!');
        } else {
            showToast(data.error || 'Sync failed', true);
        }
    } catch (e) {
        showToast('Network error syncing classes', true);
    } finally {
        btn.innerHTML = origContent;
        btn.disabled = false;
    }
}

// Zoom & Pan implementation helpers
function zoom(amount: number, multiplicative: boolean = false): void {
    if (multiplicative) {
        zoomLevel *= amount;
    } else {
        zoomLevel += amount;
    }

    // Clamp zoom level to reasonable limits (10% to 500%)
    if (zoomLevel < 0.1) zoomLevel = 0.1;
    if (zoomLevel > 5.0) zoomLevel = 5.0;

    updateZoomTransform();
    updateZoomDisplay();
    renderAnnotations(); // Re-derive zoom-compensated stroke/handle/font sizes.
}

function resetZoom(): void {
    if (!imageLayer.naturalWidth) return;
    const containerRect = container.getBoundingClientRect();
    const imgW = imageLayer.naturalWidth;
    const imgH = imageLayer.naturalHeight;

    const scaleX = (containerRect.width - 24) / imgW;
    const scaleY = (containerRect.height - 24) / imgH;

    // Fit completely in window by default
    zoomLevel = Math.min(scaleX, scaleY);

    // Limit max fit zoom to 1.0
    if (zoomLevel > 1.0) zoomLevel = 1.0;

    panX = 0;
    panY = 0;

    updateZoomTransform();
    updateZoomDisplay();
    renderAnnotations();
}

function updateZoomTransform(): void {
    zoomWrapper.style.transform = `translate(${panX}px, ${panY}px) scale(${zoomLevel})`;
}

function updateZoomDisplay(): void {
    requireEl<HTMLElement>('lblZoomPercent').textContent = `${Math.round(zoomLevel * 100)}%`;
}

interface BrowseFolderResponse {
    success: boolean;
    path?: string;
    canceled?: boolean;
    error?: string;
}

// Opens a native OS folder picker on the server machine (works because this
// is a local app - the server and the browser are on the same computer) and
// reloads the page against the chosen dataset folder.
function setupFolderBrowser(): void {
    const btn = document.getElementById('btnBrowseFolder') as HTMLButtonElement | null;
    if (!btn) return;
    const origContent = btn.innerHTML;

    btn.addEventListener('click', async () => {
        btn.disabled = true;

        try {
            const res = await fetch(`/api/project/${projectId}/browse_folder/`, { method: 'POST' });
            const data: BrowseFolderResponse = await res.json();

            if (data.success && data.path) {
                showToast('Dataset folder updated - reloading...');
                location.reload();
                return;
            }
            if (!data.canceled) {
                showToast(data.error || 'Failed to set dataset folder', true);
            }
        } catch (e) {
            showToast('Network error opening folder picker', true);
        } finally {
            btn.disabled = false;
            btn.innerHTML = origContent;
        }
    });
}

// Start
setupFolderBrowser();
setupExportLocationBrowser();
setupClassLabelsEditor();
initUI();
