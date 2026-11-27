// Azunt.Signature: independent visual signature capture, without external dependencies.
const sessions = new WeakMap();
const maxDataUrlLength = 20000; // below default Blazor Server message limit, including envelope
const lifetimeMs = 240000;

export function cancelSignature(dialog) {
    if (dialog) sessions.get(dialog)?.finish(null);
}

export function captureSignature(dialog) {
    if (!dialog?.isConnected || dialog.open || sessions.has(dialog)) return Promise.resolve(null);
    const canvas = dialog.querySelector('canvas');
    const insert = dialog.querySelector('[data-signature-action="insert"]');
    const clear = dialog.querySelector('[data-signature-action="clear"]');
    const error = dialog.querySelector('[data-signature-error]');
    const input = dialog.querySelector('[data-signature-text]');
    const typePanel = dialog.querySelector('[data-signature-type-panel]');
    const drawHint = dialog.querySelector('[data-signature-draw-hint]');
    const modes = Array.from(dialog.querySelectorAll('[data-signature-mode]'));
    const ctx = canvas?.getContext('2d');
    if (!ctx || !insert || !clear || !error || !input || !typePanel || !drawHint || modes.length !== 2) return Promise.reject(new Error('Signature dialog is unavailable.'));

    return new Promise((resolve, reject) => {
        let pointer = null, previous = null, hasInk = false, settled = false, timer, observer;
        let mode = 'draw', drawing = null, drawnInk = false;
        const listeners = new AbortController();
        const on = (target, type, callback) => target.addEventListener(type, callback, { signal: listeners.signal });
        const message = text => { error.textContent = text; error.hidden = !text; };
        const stopPointer = () => {
            const id = pointer;
            pointer = null;
            previous = null;
            if (id !== null && canvas.hasPointerCapture(id)) canvas.releasePointerCapture(id);
        };
        const renderTyped = () => {
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            const name = input.value.trim().replace(/\s+/gu, ' ');
            hasInk = false;
            if (name) {
                // Installed fonts only. The PNG freezes the actual glyphs for PDF/Word export.
                const family = '"Segoe Script", "Brush Script MT", "Apple Chancery", "URW Chancery L", Georgia, serif';
                let size = 64;
                ctx.textAlign = 'left';
                ctx.textBaseline = 'alphabetic';
                let metrics;
                do {
                    ctx.font = `italic ${size}px ${family}`;
                    metrics = ctx.measureText(name);
                    const width = Math.max(metrics.width, metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight);
                    const height = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
                    if (width <= canvas.width - 32 && height <= canvas.height - 24) break;
                    size -= 2;
                } while (size >= 10);
                const inkWidth = metrics.actualBoundingBoxLeft + metrics.actualBoundingBoxRight;
                const inkHeight = metrics.actualBoundingBoxAscent + metrics.actualBoundingBoxDescent;
                if (inkWidth > 0 && inkHeight > 0) {
                    const scale = Math.min(1, (canvas.width - 32) / Math.max(metrics.width, inkWidth));
                    ctx.save();
                    ctx.translate((canvas.width - inkWidth * scale) / 2, (canvas.height - inkHeight) / 2 + metrics.actualBoundingBoxAscent);
                    ctx.scale(scale, 1);
                    ctx.fillText(name, metrics.actualBoundingBoxLeft, 0);
                    ctx.restore();
                    hasInk = true;
                }
            }
            insert.disabled = !hasInk;
            message('');
        };
        const setMode = (next, focus = false) => {
            if (next !== 'draw' && next !== 'type') return;
            if (next !== mode) {
                stopPointer();
                if (mode === 'draw') {
                    drawnInk = hasInk;
                    drawing = drawnInk ? ctx.getImageData(0, 0, canvas.width, canvas.height) : null;
                }
                mode = next;
                if (mode === 'type') renderTyped();
                else {
                    ctx.clearRect(0, 0, canvas.width, canvas.height);
                    if (drawing) ctx.putImageData(drawing, 0, 0);
                    hasInk = drawnInk;
                    insert.disabled = !hasInk;
                }
                message('');
            }
            for (const button of modes) button.setAttribute('aria-pressed', String(button.dataset.signatureMode === mode));
            typePanel.hidden = mode !== 'type';
            drawHint.hidden = mode === 'type';
            canvas.classList.toggle('azunt-signature-preview', mode === 'type');
            canvas.setAttribute('aria-label', mode === 'type' ? 'Typed signature preview' : 'Signature drawing area');
            if (focus && mode === 'type') input.focus();
        };
        const wipe = () => {
            stopPointer();
            if (mode === 'type') input.value = '';
            else { drawing = null; drawnInk = false; }
            ctx.clearRect(0, 0, canvas.width, canvas.height);
            hasInk = false;
            insert.disabled = true;
            message('');
        };
        const cleanup = () => {
            clearTimeout(timer);
            observer?.disconnect();
            listeners.abort();
            wipe();
            input.value = '';
            drawing = null; drawnInk = false;
            setMode('draw');
            sessions.delete(dialog);
        };
        const finish = (result, failure) => {
            if (settled) return;
            settled = true;
            cleanup();
            if (dialog.open) dialog.close();
            if (failure) reject(failure); else resolve(result);
        };
        const position = e => {
            const rect = canvas.getBoundingClientRect();
            return {
                x: Math.max(0, Math.min(canvas.width, (e.clientX - rect.left) * canvas.width / rect.width)),
                y: Math.max(0, Math.min(canvas.height, (e.clientY - rect.top) * canvas.height / rect.height))
            };
        };
        ctx.strokeStyle = ctx.fillStyle = '#172033';
        ctx.lineWidth = 4;
        ctx.lineCap = ctx.lineJoin = 'round';
        on(input, 'input', () => { if (mode === 'type') renderTyped(); });
        on(canvas, 'pointerdown', e => {
            if (mode !== 'draw' || pointer !== null || e.button !== 0) return;
            e.preventDefault();
            pointer = e.pointerId;
            previous = position(e);
            canvas.setPointerCapture(pointer);
            ctx.beginPath();
            ctx.arc(previous.x, previous.y, ctx.lineWidth / 2, 0, Math.PI * 2);
            ctx.fill();
            hasInk = true;
            insert.disabled = false;
            message('');
        });
        on(canvas, 'pointermove', e => {
            if (e.pointerId !== pointer || !previous) return;
            e.preventDefault();
            const next = position(e);
            ctx.beginPath();
            ctx.moveTo(previous.x, previous.y);
            ctx.lineTo(next.x, next.y);
            ctx.stroke();
            previous = next;
        });
        for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'])
            on(canvas, type, e => { if (e.pointerId === pointer) stopPointer(); });
        on(dialog, 'click', e => {
            const next = e.target.closest('button[data-signature-mode]')?.dataset.signatureMode;
            if (next) { setMode(next, true); return; }
            const action = e.target.closest('button[data-signature-action]')?.dataset.signatureAction;
            if (action === 'cancel') finish(null);
            else if (action === 'clear') wipe();
            else if (action === 'insert' && hasInk && !insert.disabled) {
                // Preserve high-DPI strokes when possible. Downsample to the actual document size
                // if the transparent PNG is too large for the ordinary SignalR callback.
                let dataUrl = canvas.toDataURL('image/png');
                if (dataUrl.length > maxDataUrlLength) {
                    const compact = document.createElement('canvas');
                    compact.width = 250; compact.height = 65;
                    compact.getContext('2d').drawImage(canvas, 0, 0, 250, 65);
                    dataUrl = compact.toDataURL('image/png');
                }
                if (dataUrl.length > maxDataUrlLength || !dataUrl.startsWith('data:image/png;base64,')) {
                    message(mode === 'type' ? 'The signature image is too large. Enter a shorter name.' : 'The signature image is too large. Clear it and draw a simpler signature.');
                    return;
                }
                finish(dataUrl);
            }
        });
        // The editor also listens for Escape (e.g. fullscreen). Handle it here first.
        on(dialog, 'keydown', e => {
            if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); finish(null); }
        });
        on(dialog, 'cancel', e => { e.preventDefault(); finish(null); });
        on(dialog, 'close', () => finish(null));
        on(window, 'pagehide', () => finish(null));
        sessions.set(dialog, { finish });
        try {
            input.value = '';
            setMode('draw');
            wipe();
            dialog.showModal();
            clear.focus();
            // Close cleanly if Blazor removes the component while the user is drawing.
            observer = new MutationObserver(() => { if (!dialog.isConnected) finish(null); });
            observer.observe(document.body, { childList: true, subtree: true });
            timer = setTimeout(() => finish(null), lifetimeMs);
        } catch (ex) { finish(null, ex); }
    });
}

