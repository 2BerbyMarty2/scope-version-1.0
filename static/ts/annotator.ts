// Annotator page: canvas-based bounding box editor (draw, drag, resize, zoom/pan).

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

    interface Window {
        selectAnnotationFromList: (idx: number) => void;
        changeAnnotationClass: (idx: number, newClassId: number) => void;
        deleteAnnotation: (idx: number) => void;
    }
}

interface CurrentBox {
    x: number;
    y: number;
    w: number;
    h: number;
}

interface ResizeBounds {
    x_min: number;
    y_min: number;
    x_max: number;
    y_max: number;
}

type ResizeCorner = 'tl' | 'tr' | 'bl' | 'br';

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

let currentImageIndex = 0;
let selectedClassId = 0;

// Annotation state
let annotations: Annotation[] = [];

// Drawing state
let isDrawing = false;
let startX = 0;
let startY = 0;
let currentBox: CurrentBox | null = null;

// Crosshair alignment lines positioning
let mouseX = -1;
let mouseY = -1;

// Hover and Dragging box state
let hoveredAnnotationIndex = -1;
let isDraggingBox = false;
let draggedAnnotationIndex = -1;
let dragStartX = 0;
let dragStartY = 0;
let dragStartAnnX = 0;
let dragStartAnnY = 0;

// Selection state
let selectedAnnotationIndex = -1;

// Resizing state
let hoveredResizeCorner: ResizeCorner | null = null;
let hoveredResizeIndex = -1;
let isResizingBox = false;
let resizingAnnotationIndex = -1;
let resizingCorner: ResizeCorner | null = null;
let resizingStartBounds: ResizeBounds | null = null;

// Zoom and Pan states
let zoomLevel = 1.0;
let panX = 0;
let panY = 0;
let isSpacePressed = false;
let isPanning = false;
let panStartX = 0;
let panStartY = 0;
let panStartOffsetX = 0;
let panStartOffsetY = 0;

// High-visibility neon colors for canvas boxes to ensure clarity of labeling
const colors = ['#30d158', '#0a84ff', '#ff453a', '#ffd60a', '#bf5af2', '#ff9f0a', '#64d2ff'];

function requireEl<T extends HTMLElement>(id: string): T {
    const el = document.getElementById(id);
    if (!el) {
        throw new Error(`Expected element #${id} to exist`);
    }
    return el as T;
}

const canvas = requireEl<HTMLCanvasElement>('draw-canvas');
const ctx = canvas.getContext('2d')!;
const container = requireEl<HTMLDivElement>('canvas-container');
const imageLayer = requireEl<HTMLImageElement>('image-layer');
const zoomWrapper = requireEl<HTMLDivElement>('zoom-wrapper');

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

    // Canvas events
    canvas.addEventListener('mousedown', startDrawing);
    canvas.addEventListener('mousemove', onMouseMove);
    canvas.addEventListener('mouseup', stopDrawing);
    canvas.addEventListener('mouseleave', onMouseLeave);

    window.addEventListener('resize', () => {
        resetZoom();
    });

    // Keyboard space press tracking for panning
    document.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.code === 'Space') {
            const active = document.activeElement;
            if (active && (active.id === 'new-class-input' || active.tagName === 'INPUT')) {
                return; // Ignore spacebar keydown when typing class tag names
            }
            if (!isSpacePressed) {
                isSpacePressed = true;
                canvas.style.cursor = 'grab';
            }
            e.preventDefault();
        }
    });

    document.addEventListener('keyup', (e: KeyboardEvent) => {
        if (e.code === 'Space') {
            isSpacePressed = false;
            isPanning = false;
            canvas.style.cursor = hoveredResizeCorner ? (hoveredResizeCorner === 'tl' || hoveredResizeCorner === 'br' ? 'nwse-resize' : 'nesw-resize') : (hoveredAnnotationIndex !== -1 ? 'move' : 'crosshair');
        }
    });

    // Global keydown bindings to support Delete/Backspace keyboard deletions
    document.addEventListener('keydown', (e: KeyboardEvent) => {
        if (e.key === 'Delete' || e.key === 'Backspace') {
            const active = document.activeElement;
            if (active && active.id === 'new-class-input') {
                return; // Prevent key triggers when typing on on-the-fly class inputs
            }
            if (selectedAnnotationIndex !== -1) {
                window.deleteAnnotation(selectedAnnotationIndex);
                selectedAnnotationIndex = -1;
                hoveredAnnotationIndex = -1;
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

// Fires background AJAX to persist new categories dynamically in settings.json
async function addClassOnTheFly(newLabelName: string): Promise<void> {
    if (!newLabelName) return;
    if (settings.class_labels.includes(newLabelName)) {
        showToast('Class label already exists', true);
        return;
    }

    settings.class_labels.push(newLabelName);

    const payload = {
        selected_dataset_folder: folderPath,
        class_labels: settings.class_labels,
        image_size: settings.image_size,
        export_format: 'YOLO',
        confidence_threshold: settings.confidence_threshold,
    };

    try {
        const res = await fetch('/api/settings/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(payload),
        });
        const data: SettingsSaveResponse = await res.json();
        if (data.success) {
            showToast(`Added class "${newLabelName}"`);
            rebuildClassButtons();
            updateAnnotationsList(); // Redraw select lists to show new option
        } else {
            showToast('Failed to save class', true);
            settings.class_labels.pop(); // Revert
        }
    } catch (e) {
        showToast('Network error saving class', true);
        settings.class_labels.pop(); // Revert
    }
}

// Loads an image into the canvas layer by its array index
async function loadImg(index: number): Promise<void> {
    if (index < 0 || index >= images.length) return;
    currentImageIndex = index;

    const filename = images[index];
    imageInfoEl.textContent = `[${index + 1} / ${images.length}]`;

    requireEl<HTMLButtonElement>('btnPrev').disabled = index === 0;
    requireEl<HTMLButtonElement>('btnNext').disabled = index === images.length - 1;

    // Load image from API
    imageLayer.src = `/api/image_serve/?f=${encodeURIComponent(filename)}`;
    imageLayer.onload = () => {
        imageLayer.style.display = 'block';

        // Render canvas and zoom wrapper at original high-resolution
        const imgW = imageLayer.naturalWidth;
        const imgH = imageLayer.naturalHeight;

        zoomWrapper.style.width = `${imgW}px`;
        zoomWrapper.style.height = `${imgH}px`;
        canvas.width = imgW;
        canvas.height = imgH;

        // Reset and fit image layout completely on load
        setTimeout(() => {
            resetZoom();
        }, 60);

        loadAnnotations(filename);

        // Dynamic metadata panel rendering
        const metaName = requireEl<HTMLElement>('meta-name');
        metaName.textContent = filename;
        metaName.title = filename;
        requireEl<HTMLElement>('meta-index').textContent = `${currentImageIndex + 1} / ${images.length}`;
        requireEl<HTMLElement>('meta-resolution').textContent = `${imgW} x ${imgH} px`;
    };
}

// Fetches existing annotations for the loaded image from the backend
async function loadAnnotations(filename: string): Promise<void> {
    annotations = [];
    try {
        const res = await fetch(`/api/annotations/?f=${encodeURIComponent(filename)}`);
        if (res.ok) {
            const data: AnnotationsApiResponse = await res.json();
            annotations = data.annotations || [];
        }
    } catch (e) {
        console.error(e);
    }
    updateAnnotationsList();
    redraw();

    // Auto-annotate if no annotations are loaded and auto-annotate is checked
    if (annotations.length === 0 && requireEl<HTMLInputElement>('chkAutoAnnotateOnLoad').checked) {
        runAutoDetect(filename);
    }
}

// Sends annotations array to the backend to write .txt file
async function saveAnnotations(): Promise<void> {
    const filename = images[currentImageIndex];
    const btn = requireEl<HTMLButtonElement>('btnSave');
    btn.textContent = 'Saving Annotations...';
    btn.disabled = true;
    try {
        const res = await fetch(`/api/annotations/`, {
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

function startDrawing(e: MouseEvent): void {
    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width / canvas.width;
    const scaleY = rect.height / canvas.height;
    startX = (e.clientX - rect.left) / scaleX;
    startY = (e.clientY - rect.top) / scaleY;

    if (isSpacePressed) {
        // Enter space-drag Panning
        isPanning = true;
        canvas.style.cursor = 'grabbing';
        panStartX = e.clientX;
        panStartY = e.clientY;
        panStartOffsetX = panX;
        panStartOffsetY = panY;
        return;
    }

    if (hoveredResizeCorner) {
        // Enter resizing mode!
        isResizingBox = true;
        resizingAnnotationIndex = hoveredResizeIndex;
        resizingCorner = hoveredResizeCorner;
        selectedAnnotationIndex = resizingAnnotationIndex; // Active select

        const ann = annotations[resizingAnnotationIndex];
        const imgW = canvas.width;
        const imgH = canvas.height;

        const w = ann.width * imgW;
        const h = ann.height * imgH;
        const x = (ann.x_center * imgW) - (w / 2);
        const y = (ann.y_center * imgH) - (h / 2);

        resizingStartBounds = {
            x_min: x,
            y_min: y,
            x_max: x + w,
            y_max: y + h,
        };
    } else if (hoveredAnnotationIndex !== -1) {
        // Enter dragging mode for existing box
        isDraggingBox = true;
        draggedAnnotationIndex = hoveredAnnotationIndex;
        dragStartX = startX;
        dragStartY = startY;
        selectedAnnotationIndex = draggedAnnotationIndex; // Active select

        const ann = annotations[draggedAnnotationIndex];
        dragStartAnnX = ann.x_center * canvas.width;
        dragStartAnnY = ann.y_center * canvas.height;
    } else {
        // Clicked outside any boxes: deselect active box
        selectedAnnotationIndex = -1;

        // Enter normal box drawing mode
        isDrawing = true;
        currentBox = { x: startX, y: startY, w: 0, h: 0 };
    }
    updateAnnotationsList();
    redraw();
}

function onMouseMove(e: MouseEvent): void {
    if (isPanning) {
        const dx = e.clientX - panStartX;
        const dy = e.clientY - panStartY;
        panX = panStartOffsetX + dx;
        panY = panStartOffsetY + dy;
        updateZoomTransform();
        return;
    }

    const rect = canvas.getBoundingClientRect();
    const scaleX = rect.width / canvas.width;
    const scaleY = rect.height / canvas.height;
    mouseX = (e.clientX - rect.left) / scaleX;
    mouseY = (e.clientY - rect.top) / scaleY;

    if (isResizingBox && resizingStartBounds) {
        // Perform resizing computations based on active handle
        const ann = annotations[resizingAnnotationIndex];
        const imgW = canvas.width;
        const imgH = canvas.height;

        let x_min = resizingStartBounds.x_min;
        let y_min = resizingStartBounds.y_min;
        let x_max = resizingStartBounds.x_max;
        let y_max = resizingStartBounds.y_max;

        if (resizingCorner === 'tl') {
            x_min = Math.max(0, Math.min(x_max - 5, mouseX));
            y_min = Math.max(0, Math.min(y_max - 5, mouseY));
        } else if (resizingCorner === 'tr') {
            x_max = Math.max(x_min + 5, Math.min(imgW, mouseX));
            y_min = Math.max(0, Math.min(y_max - 5, mouseY));
        } else if (resizingCorner === 'bl') {
            x_min = Math.max(0, Math.min(x_max - 5, mouseX));
            y_max = Math.max(y_min + 5, Math.min(imgH, mouseY));
        } else if (resizingCorner === 'br') {
            x_max = Math.max(x_min + 5, Math.min(imgW, mouseX));
            y_max = Math.max(y_min + 5, Math.min(imgH, mouseY));
        }

        const w = x_max - x_min;
        const h = y_max - y_min;

        ann.x_center = (x_min + w / 2) / imgW;
        ann.y_center = (y_min + h / 2) / imgH;
        ann.width = w / imgW;
        ann.height = h / imgH;
    } else if (isDraggingBox) {
        // Reposition existing box center coordinates
        const deltaX = mouseX - dragStartX;
        const deltaY = mouseY - dragStartY;

        const imgW = canvas.width;
        const imgH = canvas.height;

        const newCanvasCenterX = dragStartAnnX + deltaX;
        const newCanvasCenterY = dragStartAnnY + deltaY;

        const ann = annotations[draggedAnnotationIndex];
        ann.x_center = newCanvasCenterX / imgW;
        ann.y_center = newCanvasCenterY / imgH;

        // Constrain box boundaries inside canvas edges
        ann.x_center = Math.max(ann.width / 2, Math.min(1 - ann.width / 2, ann.x_center));
        ann.y_center = Math.max(ann.height / 2, Math.min(1 - ann.height / 2, ann.y_center));
    } else if (isDrawing && currentBox) {
        // Update active drawing box dimensions
        currentBox.w = mouseX - startX;
        currentBox.h = mouseY - startY;
    } else {
        // If idle, check corner resizing handles first
        let foundResizeCorner: ResizeCorner | null = null;
        let foundResizeIndex = -1;

        const imgW = canvas.width;
        const imgH = canvas.height;
        const handleRadius = 6 / zoomLevel;

        // Check active selected box corners first, then check other visible active class boxes
        const checkList: { idx: number; ann: Annotation }[] = [];
        if (selectedAnnotationIndex !== -1) {
            checkList.push({ idx: selectedAnnotationIndex, ann: annotations[selectedAnnotationIndex] });
        }
        annotations.forEach((ann, idx) => {
            if (idx !== selectedAnnotationIndex && ann.class_id === selectedClassId) {
                checkList.push({ idx, ann });
            }
        });

        for (const item of checkList) {
            const idx = item.idx;
            const ann = item.ann;

            const w = ann.width * imgW;
            const h = ann.height * imgH;
            const x = (ann.x_center * imgW) - (w / 2);
            const y = (ann.y_center * imgH) - (h / 2);

            const corners: Record<ResizeCorner, { x: number; y: number }> = {
                tl: { x: x, y: y },
                tr: { x: x + w, y: y },
                bl: { x: x, y: y + h },
                br: { x: x + w, y: y + h },
            };

            for (const key of Object.keys(corners) as ResizeCorner[]) {
                const c = corners[key];
                const dist = Math.sqrt((mouseX - c.x) ** 2 + (mouseY - c.y) ** 2);
                if (dist <= handleRadius) {
                    foundResizeCorner = key;
                    foundResizeIndex = idx;
                    break;
                }
            }
            if (foundResizeCorner) break;
        }

        if (foundResizeCorner) {
            hoveredResizeCorner = foundResizeCorner;
            hoveredResizeIndex = foundResizeIndex;
            hoveredAnnotationIndex = -1;

            if (foundResizeCorner === 'tl' || foundResizeCorner === 'br') {
                canvas.style.cursor = 'nwse-resize';
            } else {
                canvas.style.cursor = 'nesw-resize';
            }
        } else {
            hoveredResizeCorner = null;
            hoveredResizeIndex = -1;

            // Defaults to standard hover select check
            let foundHover = -1;
            for (let i = annotations.length - 1; i >= 0; i--) {
                const ann = annotations[i];
                if (ann.class_id !== selectedClassId) {
                    continue;
                }

                const w = ann.width * imgW;
                const h = ann.height * imgH;
                const x = (ann.x_center * imgW) - (w / 2);
                const y = (ann.y_center * imgH) - (h / 2);

                if (mouseX >= x && mouseX <= x + w && mouseY >= y && mouseY <= y + h) {
                    foundHover = i;
                    break;
                }
            }

            hoveredAnnotationIndex = foundHover;
            if (hoveredAnnotationIndex !== -1) {
                canvas.style.cursor = isSpacePressed ? 'grab' : 'move';
            } else {
                canvas.style.cursor = isSpacePressed ? 'grab' : 'crosshair';
            }
        }
    }
    redraw();
}

function onMouseLeave(): void {
    mouseX = -1;
    mouseY = -1;
    stopDrawing();
}

function stopDrawing(): void {
    if (isPanning) {
        isPanning = false;
        canvas.style.cursor = isSpacePressed ? 'grab' : 'crosshair';
        return;
    }

    if (isResizingBox) {
        isResizingBox = false;
        resizingAnnotationIndex = -1;
        resizingCorner = null;
        updateAnnotationsList();
        redraw();
        return;
    }

    if (isDraggingBox) {
        isDraggingBox = false;
        draggedAnnotationIndex = -1;
        updateAnnotationsList();
        redraw();
        return;
    }

    if (!isDrawing || !currentBox) return;
    isDrawing = false;

    if (Math.abs(currentBox.w) > 5 && Math.abs(currentBox.h) > 5) {
        let x = currentBox.x;
        let y = currentBox.y;
        let w = currentBox.w;
        let h = currentBox.h;

        if (w < 0) { x += w; w = Math.abs(w); }
        if (h < 0) { y += h; h = Math.abs(h); }

        const imgW = canvas.width;
        const imgH = canvas.height;

        const x_center = (x + w / 2) / imgW;
        const y_center = (y + h / 2) / imgH;
        const norm_w = w / imgW;
        const norm_h = h / imgH;

        const newIndex = annotations.push({
            class_id: selectedClassId,
            x_center, y_center, width: norm_w, height: norm_h,
        }) - 1;

        selectedAnnotationIndex = newIndex; // Auto-select newly created box
        updateAnnotationsList();
    }
    currentBox = null;
    redraw();
}

function redraw(): void {
    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const imgW = canvas.width;
    const imgH = canvas.height;

    // Draw annotations
    annotations.forEach((ann, idx) => {
        const w = ann.width * imgW;
        const h = ann.height * imgH;
        const x = (ann.x_center * imgW) - (w / 2);
        const y = (ann.y_center * imgH) - (h / 2);

        const color = colors[ann.class_id % colors.length];
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5 / zoomLevel;
        ctx.strokeRect(x, y, w, h);

        // Highlight selector outlines if active
        if (idx === selectedAnnotationIndex) {
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 1 / zoomLevel;
            ctx.setLineDash([2 / zoomLevel, 2 / zoomLevel]); // Clean selection dotted guide
            ctx.strokeRect(x - 2 / zoomLevel, y - 2 / zoomLevel, w + 4 / zoomLevel, h + 4 / zoomLevel);
            ctx.setLineDash([]);

            // Draw square corner resize handle dots
            ctx.fillStyle = '#ffffff';
            ctx.strokeStyle = '#000000';
            ctx.lineWidth = 1 / zoomLevel;

            const handleSz = 6 / zoomLevel;
            const handles = [
                { x: x, y: y },          // TL
                { x: x + w, y: y },      // TR
                { x: x, y: y + h },      // BL
                { x: x + w, y: y + h },  // BR
            ];

            handles.forEach((hnd) => {
                ctx.fillRect(hnd.x - handleSz / 2, hnd.y - handleSz / 2, handleSz, handleSz);
                ctx.strokeRect(hnd.x - handleSz / 2, hnd.y - handleSz / 2, handleSz, handleSz);
            });
        }

        // Draw label bg
        ctx.fillStyle = color;
        const lbl = settings.class_labels[ann.class_id] || String(ann.class_id);
        ctx.font = `bold ${Math.round(10 / zoomLevel)}px 'Inter', sans-serif`;
        const textWidth = ctx.measureText(lbl).width;
        ctx.fillRect(x, y - 14 / zoomLevel, textWidth + 8 / zoomLevel, 14 / zoomLevel);

        // Draw text
        ctx.fillStyle = '#000000';
        ctx.fillText(lbl, x + 4 / zoomLevel, y - 4 / zoomLevel);
    });

    // Draw drawing bounding box
    if (isDrawing && currentBox) {
        const color = colors[selectedClassId % colors.length];
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.5 / zoomLevel;
        ctx.strokeRect(currentBox.x, currentBox.y, currentBox.w, currentBox.h);
        ctx.fillStyle = color + '22'; // Transparent drawing box
        ctx.fillRect(currentBox.x, currentBox.y, currentBox.w, currentBox.h);
    }

    // Draw alignment crosshair cursor lines if mouse coordinates are valid
    if (mouseX >= 0 && mouseX <= canvas.width && mouseY >= 0 && mouseY <= canvas.height) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.22)';
        ctx.lineWidth = 1 / zoomLevel;
        ctx.setLineDash([4 / zoomLevel, 4 / zoomLevel]); // Standard dashed crosshair lines

        // Horizontal line
        ctx.beginPath();
        ctx.moveTo(0, mouseY);
        ctx.lineTo(canvas.width, mouseY);
        ctx.stroke();

        // Vertical line
        ctx.beginPath();
        ctx.moveTo(mouseX, 0);
        ctx.lineTo(mouseX, canvas.height);
        ctx.stroke();

        ctx.setLineDash([]); // Reset line dash state
    }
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

        div.innerHTML = `
            <div class="flex items-center" style="gap: 8px; flex: 1; cursor: pointer;" onclick="selectAnnotationFromList(${idx}); event.stopPropagation();">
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

window.selectAnnotationFromList = function (idx: number): void {
    selectedAnnotationIndex = idx;
    updateAnnotationsList();
    redraw();
};

window.changeAnnotationClass = function (idx: number, newClassId: number): void {
    if (annotations[idx]) {
        annotations[idx].class_id = newClassId;
        updateAnnotationsList();
        redraw();
    }
};

window.deleteAnnotation = function (idx: number): void {
    annotations.splice(idx, 1);
    updateAnnotationsList();
    redraw();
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
        const res = await fetch('/api/auto_detect/', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ f: filename }),
        });
        const data: AutoDetectResponse = await res.json();

        // Only update annotations if the user is still on the same image!
        if (filename === images[currentImageIndex]) {
            if (data.success) {
                annotations = data.annotations || [];
                updateAnnotationsList();
                redraw();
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
        const res = await fetch('/api/sync_model_classes/', {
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
}

function updateZoomTransform(): void {
    zoomWrapper.style.transform = `translate(${panX}px, ${panY}px) scale(${zoomLevel})`;
}

function updateZoomDisplay(): void {
    requireEl<HTMLElement>('lblZoomPercent').textContent = `${Math.round(zoomLevel * 100)}%`;
}

// Start
initUI();
