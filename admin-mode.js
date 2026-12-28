// Reuse the verified session for all edits and uploads. Supabase enforces writes.
(function () {
    'use strict';
    const P = window.Portfolio;
    const auth = window.PortfolioAuth;
    if (!auth?.isOwner || document.body.classList.contains('admin-mode')) return;
    const sb = auth.client;
    const bucket = P.config.mediaBucket;
    const saveLabel = '<i class="fas fa-save" aria-hidden="true"></i> Lưu';
    // Essential icon-only actions stay visible even if the external font fails to load.
    const icons = {
        edit: 'M4 16 16 4a2.8 2.8 0 0 1 4 4L8 20l-5 1 1-5Zm10-10 4 4',
        camera: 'M4 7h4l2-3h4l2 3h4a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V9a2 2 0 0 1 2-2Zm12 6a4 4 0 1 1-8 0 4 4 0 0 1 8 0Z',
        remove: 'M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7m4-7v7',
        close: 'M5 5l14 14M19 5 5 19'
    };
    function iconMarkup(name) {
        return '<svg class="control-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false"><path d="' + icons[name] + '"/></svg>';
    }
    const sortables = new Map();
    const observedGrids = new WeakSet();
    const adminTables = ['settings', 'experience_items', 'project_links', 'skill_items', 'album_items'];
    // The first load may have failed before this optional editor script arrived.
    const staleTables = new Set(adminTables.filter(table =>
        document.getElementById('status-' + table)?.matches('.error, .loading')));
    // Only retry cleanup of discarded drafts created by this editor session.
    const pendingCleanup = new Set();
    let active = null;
    let working = false;
    let toastTimer;
    document.body.classList.add('admin-mode');
    const bar = document.createElement('div');
    bar.className = 'admin-bar';
    bar.innerHTML = '<div class="admin-bar-left"><i class="fas fa-cog" aria-hidden="true"></i><span><span>Chế độ </span>Quản trị</span></div>' +
        '<button class="admin-bar-exit" id="editShareCover"><i class="fas fa-share-nodes" aria-hidden="true"></i> Ảnh chia sẻ</button>' +
        '<button class="admin-bar-exit" id="exitAdmin"><i class="fas fa-sign-out-alt" aria-hidden="true"></i> Thoát</button>';
    document.body.prepend(bar);
    const cleanupButton = document.createElement('button'); cleanupButton.id = 'cleanupUploads'; cleanupButton.className = 'admin-bar-exit'; bar.appendChild(cleanupButton);
    cleanupButton.onclick = () => pageAction(async () => { if (await removeFiles([...pendingCleanup])) showToast('Đã dọn các file chờ.'); });
    const overlay = document.createElement('div');
    overlay.className = 'admin-modal-overlay';
    overlay.style.display = 'none';
    overlay.setAttribute('aria-labelledby', 'adminModalTitle');
    overlay.innerHTML = '<div class="admin-modal"><div class="admin-modal-header"><h3 id="adminModalTitle">Chỉnh sửa</h3><button class="admin-modal-close" id="adminModalClose" aria-label="Đóng cửa sổ chỉnh sửa">' + iconMarkup('close') + '</button></div><div class="admin-modal-body" id="adminModalBody"></div><div class="admin-modal-footer"><button class="admin-save-btn" id="adminModalSave">' + saveLabel + '</button></div></div>';
    document.body.appendChild(overlay);
    const toast = document.createElement('div');
    toast.className = 'admin-toast';
    toast.setAttribute('role', 'status');
    toast.setAttribute('aria-live', 'polite');
    document.body.appendChild(toast);
    const progress = document.createElement('div');
    progress.className = 'admin-upload-progress';
    progress.style.display = 'none';
    progress.innerHTML = '<div class="admin-progress-fill" id="adminProgressFill"></div><span class="admin-progress-text" id="adminProgressText"></span>';
    document.body.appendChild(progress);
    const $ = id => document.getElementById(id);
    const saveWarning = document.createElement('p');
    saveWarning.setAttribute('role', 'alert');
    saveWarning.hidden = true;
    $('adminModalSave').before(saveWarning);
    const dialog = P.createDialog(overlay, {
        display: 'flex', canClose: () => !active || !active.busy,
        onClose: () => {
            const state = active;
            active = null;
            if (state?.expired) {
                window.location.replace('/admin');
                return;
            }
            if (state) cleanupDraft(state);
            if (state?.uncertain && !state.cover) pageAction(refresh);
            syncBusy();
        }
    });
    window.addEventListener('portfolioSessionEnded', event => {
        if (!active) return;
        event.preventDefault();
        active.expired = true;
        active.uncertain = true;
        saveWarning.textContent = 'Phiên đăng nhập đã kết thúc. Hãy sao chép phần cần giữ rồi đóng cửa sổ để đăng nhập lại.';
        syncBusy();
    });
    $('adminModalClose').addEventListener('click', () => dialog.close());
    $('editShareCover').addEventListener('click', openShareCover);
    overlay.addEventListener('click', e => { if (e.target === overlay) dialog.close(); });
    $('exitAdmin').addEventListener('click', async () => {
        if (working || active?.busy) return;
        dialog.close();
        working = true;
        syncBusy();
        try { await auth.signOut(); }
        finally { window.location.reload(); }
    });
    function showToast(message, type = 'success') {
        clearTimeout(toastTimer); toast.textContent = message; toast.className = 'admin-toast ' + type + ' show';
        toastTimer = setTimeout(() => { toast.className = 'admin-toast'; }, 5000);
    }
    function conflict() {
        const error = new Error('Nội dung đã thay đổi ở nơi khác. Hãy tải lại dữ liệu trước khi chỉnh sửa tiếp.');
        error.definite = error.conflict = true;
        return error;
    }
    async function checked(query, requireRows = false, writing = false) {
        try {
            const result = await query;
            if (!result || result.error || result.status >= 400) {
                if (result?.error?.code === 'PT409') throw conflict();
                const error = new Error(result?.error?.message || 'Không nhận được phản hồi từ máy chủ.');
                const status = Number(result?.status || result?.error?.statusCode || 0);
                error.definite = (status >= 400 && status < 500 && ![408, 499].includes(status)) || /^(?:[0-9A-Z]{5}|PGRST\d+)$/.test(result?.error?.code || '');
                throw error;
            }
            if (typeof requireRows === 'function') {
                if (!requireRows(result.data)) throw new Error('Máy chủ chưa xác nhận đúng dữ liệu đã lưu.');
            } else if (requireRows && (!result.data || (Array.isArray(result.data) && !result.data.length))) throw new Error('Không nhận được bản ghi đã lưu.');
            return result.data;
        } catch (error) {
            if (writing && !error.definite) {
                error.uncertain = true;
                error.message += active
                    ? ' Chưa xác định kết quả ghi. Hãy đóng cửa sổ và kiểm tra lại dữ liệu trước khi lưu tiếp.'
                    : ' Chưa xác định kết quả ghi. Hãy kiểm tra dữ liệu trước khi thử lại.';
                // A request may have committed before its response was lost. Retain its files.
                if (active) {
                    active.uncertain = true;
                    for (const path of active.uploads) sessionUploads.delete(path);
                    active.uploads.clear();
                }
            }
            throw error;
        }
    }
    function loadedRows(table) {
        const rows = window.getPortfolioRows(table);
        if (!Array.isArray(rows)) throw conflict();
        return rows;
    }
    function getLoadedRow(table, id) {
        const row = loadedRows(table).find(row => String(row.id) === String(id));
        if (!row) throw conflict();
        return row;
    }
    function originalExperience(id) {
        if (!id) return null;
        const row = getLoadedRow('experience_items', id);
        return { id: row.id, company: row.company, year: row.year ?? null, role_vi: row.role_vi ?? null, role_en: row.role_en ?? null };
    }
    function linkSnapshot(rows) {
        return rows.map(row => ({ id: row.id, url: row.url ?? null, file_path: row.file_path ?? null, sort_order: row.sort_order ?? null }));
    }
    // Each operation is one database transaction. No fallback to individual writes.
    async function commitEdit(name, args, state) {
        if (state && state !== active) throw conflict();
        return checked(sb.rpc(name, args), data => data === true, true);
    }
    function updateStaleTables({ selected = adminTables, failed = [] } = {}) {
        for (const table of selected) {
            if (failed.includes(table)) staleTables.add(table);
            else staleTables.delete(table);
        }
    }
    function isStale(element) {
        const table = element.closest('[data-admin-table]')?.dataset.adminTable;
        return staleTables.has(table) || (table === 'experience_items' && staleTables.has('project_links'));
    }
    function syncBusy() {
        const busy = working || Boolean(active?.busy);
        document.querySelectorAll('.admin-edit-btn, .admin-item-controls .admin-item-btn, .admin-add-btn, .admin-bar-exit').forEach(el => {
            const disabled = busy || isStale(el);
            if ('disabled' in el) el.disabled = disabled;
            el.setAttribute('aria-disabled', String(disabled));
        });
        sortables.forEach((sortable, grid) => sortable.option('disabled', busy || Boolean(active) || isStale(grid)));
        $('adminModalSave').disabled = busy || Boolean(active?.loading || active?.uncertain || (active?.cover && !active.dirty));
        $('adminModalClose').disabled = Boolean(active?.busy);
        saveWarning.hidden = !active?.uncertain;
        overlay.querySelectorAll('input, textarea, select, .admin-modal-body button').forEach(el => {
            const canCopy = active?.uncertain && el.matches('textarea, input:not([type="file"],[type="checkbox"],[type="range"])');
            if (canCopy) el.readOnly = true;
            el.disabled = Boolean(active?.busy || active?.loading || (active?.uncertain && !canCopy)) || el.dataset.boundary === 'true';
        });
        if (!busy) $('adminModalSave').innerHTML = saveLabel;
        cleanupButton.hidden = pendingCleanup.size === 0; cleanupButton.textContent = 'Dọn file chờ (' + pendingCleanup.size + ')';
    }
    async function refresh() {
        // A newer request may take over a table. Only its completion may unlock that table.
        updateStaleTables({ failed: adminTables });
        if (typeof window.fetchDynamicData !== 'function') { window.location.reload(); return false; }
        let result;
        try { result = await window.fetchDynamicData(); }
        catch (error) {
            syncBusy();
            showToast('Không thể cập nhật giao diện. Hãy tải lại trang trước khi chỉnh sửa tiếp. ' + error.message, 'error');
            return false;
        }
        updateStaleTables(result);
        setupAll();
        if (staleTables.size) {
            showToast('Một số mục chưa tải lại được. Hãy bấm Thử lại ở mục bị lỗi trước khi chỉnh sửa tiếp.', 'error');
            return false;
        }
        return true;
    }
    function beginEditor(title, html, trigger) {
        if (working || active?.busy) return null;
        dialog.close();
        const state = { busy: false, loading: false, uploads: new Set(), settings: window.getPortfolioRows('settings') }; active = state;
        $('adminModalTitle').textContent = title; $('adminModalBody').innerHTML = html; $('adminModalSave').onclick = null;
        syncBusy(); dialog.open(trigger); return state;
    }
    function saveHandler(state, operation) {
        $('adminModalSave').onclick = async () => {
            if (active !== state || state.busy || state.loading || state.uncertain || working) return;
            state.busy = true; syncBusy(); $('adminModalSave').textContent = 'Đang lưu...';
            try {
                if (await operation() === false) {
                    state.busy = false;
                    dialog.close();
                    showToast('Không có thay đổi cần lưu.');
                    return;
                }
                // Closing the dialog clears active. Keep old cards locked until the read finishes.
                working = true; state.busy = false; dialog.close();
                if (state.cover) showToast('Đã lưu ảnh chia sẻ. Zalo có thể vẫn hiển thị ảnh cũ một thời gian.');
                else if (await refresh()) showToast('Đã lưu thành công!');
            }
            catch (error) {
                if (error.conflict) state.uncertain = true;
                if (state.uncertain && !state.expired) {
                    saveWarning.textContent = (error.conflict ? 'Nội dung đã được sửa ở nơi khác.' : 'Chưa xác nhận được kết quả lưu.')
                        + (state.cover ? ' Hãy đóng rồi mở lại mục Ảnh chia sẻ để kiểm tra.' : ' Hãy sao chép phần cần giữ rồi đóng cửa sổ để tải lại dữ liệu.');
                }
                showToast('Lỗi: ' + error.message, 'error');
            }
            finally { working = false; state.busy = false; syncBusy(); }
        };
    }
    function field(id, label, type = 'text', rows = 4) {
        const control = type === 'textarea' ? '<textarea id="' + id + '" rows="' + rows + '"></textarea>' : '<input id="' + id + '" class="admin-input" type="' + type + '">';
        return '<div class="admin-form-group"><label for="' + id + '">' + label + '</label>' + control + '</div>';
    }
    function validUrl(value, label, allowEmpty = false) {
        const trimmed = String(value || '').trim(); if (!trimmed && allowEmpty) return '';
        const url = P.safeUrl(trimmed); if (!url) throw new Error(label + ' phải là địa chỉ http:// hoặc https:// hợp lệ.'); return url;
    }
    function storedMediaUrl(value) {
        // Validate against the current origin but never persist the preview host in the database.
        return P.safeUrl(value, { allowRelative: true }) ? value.trim() : '';
    }
    function validateFile(file, kind) {
        if (!file) throw new Error('Vui lòng chọn file.');
        if (!file.size) throw new Error('Tệp trống. Vui lòng chọn tệp khác.');
        const image = /^image\/(jpeg|png|webp|gif|avif)$/i.test(file.type), video = /^video\/(mp4|webm|quicktime|ogg)$/i.test(file.type), pdf = file.type === 'application/pdf';
        if ((kind === 'image' && !image) || (kind === 'pdf' && !pdf) || (kind === 'media' && !image && !video)) throw new Error(kind === 'pdf' ? 'Vui lòng chọn file PDF.' : 'Hỗ trợ ảnh JPG, PNG, WebP, GIF, AVIF và video MP4, WebM, MOV, OGV.');
        const maxMB = video ? 250 : 20;
        if (file.size > maxMB * 1024 * 1024) throw new Error('File vượt quá dung lượng ' + maxMB + ' MB.');
    }
    // One owner-only Storage object. It is never part of the album or draft cleanup.
    async function openShareCover() {
        const state = beginEditor('Ảnh chia sẻ liên kết', `
            <canvas id="shareCoverPreview" width="1200" height="630" role="img" aria-label="Xem trước ảnh chia sẻ"></canvas>
            <p id="shareCoverStatus" class="admin-status" role="status">Đang tải ảnh chia sẻ…</p>
            <div class="share-cover-actions">
                <button type="button" id="shareCoverPick" class="admin-save-btn">Chọn ảnh</button>
                <input type="file" id="shareCoverFile" accept="image/jpeg,image/png,image/webp" hidden>
                <button type="button" id="shareCoverReset">Dùng ảnh mặc định</button>
            </div>
            <div id="shareCoverOptions" hidden>
                <label for="shareCoverLayout">Bố cục</label>
                <select id="shareCoverLayout" class="admin-input">
                    <option value="portrait">Chân dung kèm tên và vai trò</option>
                    <option value="full">Ảnh phủ toàn khung</option>
                </select>
                <label id="sharePositionLabel" for="sharePosition">Vị trí ảnh</label>
                <input type="range" id="sharePosition" min="0" max="100" value="19">
            </div>
            <p class="share-cover-hint">Chỉ dùng khi chia sẻ link. Chọn ảnh JPG, PNG hoặc WebP tối đa 20 MB.</p>`, $('editShareCover'));
        if (!state) return;
        state.cover = true;
        const canvas = $('shareCoverPreview'), status = $('shareCoverStatus'), file = $('shareCoverFile');
        const layout = $('shareCoverLayout'), position = $('sharePosition'), options = $('shareCoverOptions');
        const storage = sb.storage.from(bucket), path = 'share/portfolio.jpg';
        let version, renderer, photo, original;
        function message(text, error = false) {
            status.textContent = text;
            status.classList.toggle('error', error);
        }
        async function readVersion() {
            const files = await checked(storage.list('share', { search: 'portfolio.jpg' }), Array.isArray);
            const match = files.find(row => row.name === 'portfolio.jpg');
            if (!match) return null;
            if (!match.id || !match.updated_at) throw new Error('Không xác định được phiên bản ảnh.');
            return match.id + ':' + match.updated_at;
        }
        function drawPhoto(reset) {
            const template = layout.value === 'portrait';
            const ratio = photo.naturalWidth / photo.naturalHeight;
            const frame = (template ? 550 : 1200) / 630;
            if (reset) position.value = ratio < frame ? '19' : '50';
            position.hidden = $('sharePositionLabel').hidden = Math.abs(ratio - frame) < 0.001;
            $('sharePositionLabel').textContent = ratio < frame ? 'Căn ảnh theo chiều dọc' : 'Căn ảnh theo chiều ngang';
            renderer.drawCover(canvas, photo, template, position.valueAsNumber / 100);
        }
        async function prepare(source) {
            state.loading = true;
            message('Đang tải ảnh chia sẻ…');
            syncBusy();
            try {
                if (!renderer) {
                    renderer = await import('./share-card.mjs');
                    version = await readVersion();
                }
                const custom = source === 'saved' && version;
                const uploading = source instanceof File;
                let sourceBlob = source;
                if (uploading) {
                    if (!/^image\/(jpeg|png|webp)$/.test(source.type)) throw new Error('Vui lòng chọn ảnh JPG, PNG hoặc WebP.');
                    validateFile(source, 'image');
                    await renderer.loadCoverFonts();
                } else {
                    const url = custom ? storage.getPublicUrl(path).data.publicUrl + '?v=' + encodeURIComponent(version) : '/og-image.jpg';
                    const response = await fetch(url, { signal: AbortSignal.timeout(10000) });
                    if (!response.ok) throw new Error('Không tải được ảnh. Hãy thử lại.');
                    sourceBlob = await response.blob();
                }
                const image = new Image();
                image.src = URL.createObjectURL(sourceBlob);
                try { await image.decode(); }
                catch { throw new Error('Không đọc được ảnh. Hãy chọn một tệp khác.'); }
                finally { URL.revokeObjectURL(image.src); }
                if (state !== active) return;
                photo = image;
                if (uploading) {
                    layout.value = image.naturalWidth < image.naturalHeight ? 'portrait' : 'full';
                    drawPhoto(true);
                    options.hidden = false;
                } else {
                    renderer.drawCover(canvas, image, false, 0.5);
                    original = sourceBlob;
                    options.hidden = true;
                }
                state.dirty = uploading || (source === 'default' && Boolean(version));
                message(state.dirty ? 'Bản xem trước · Bấm Lưu để áp dụng.' :
                    (custom ? 'Ảnh đang dùng · 1200 × 630 px' : 'Ảnh mặc định · 1200 × 630 px'));
            } catch (error) {
                if (state === active) {
                    const reason = version === undefined ? 'Không tải được thông tin ảnh. Hãy đóng rồi mở lại.' : error.message;
                    message(reason + (state.dirty ? ' Bản nháp cũ vẫn được giữ.' : ''), true);
                }
            } finally {
                state.loading = version === undefined;
                if (state === active) syncBusy();
            }
        }
        $('shareCoverPick').onclick = () => file.click();
        file.onchange = () => { const selected = file.files[0]; file.value = ''; if (selected) prepare(selected); };
        $('shareCoverReset').onclick = () => prepare('default');
        layout.onchange = () => drawPhoto(true);
        position.oninput = () => drawPhoto(false);
        saveHandler(state, async () => {
            if (!state.dirty) return false;
            const blob = options.hidden ? original : await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.94));
            if (blob?.type !== 'image/jpeg' || !blob.size || blob.size > 2 * 1024 * 1024) throw new Error('Không tạo được ảnh chia sẻ.');
            if (await readVersion() !== version) throw conflict();
            if (active !== state || state.expired) throw conflict();
            await checked(storage.upload(path, blob, { contentType: 'image/jpeg', cacheControl: '0', upsert: Boolean(version) }),
                data => data?.path === path && (!data.fullPath || data.fullPath === bucket + '/' + path), true);
        });
        await prepare('saved');
    }
    function readFilePart(blob) {
        return new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String.fromCharCode(...new Uint8Array(reader.result)));
            reader.onerror = reader.onabort = () => reject(new Error('Không đọc được file PDF.'));
            reader.readAsArrayBuffer(blob);
        });
    }
    async function validatePdf(file) {
        // Check the signature and end marker without loading the full CV into memory.
        const [header, tail] = await Promise.all([readFilePart(file.slice(0, 10)), readFilePart(file.slice(-1024))]);
        if (!/^%PDF-(?:1\.[0-7]|2\.0)[\r\n]/.test(header) || !/%%EOF[\0\t\n\f\r ]*$/.test(tail)) {
            throw new Error('File PDF không hợp lệ hoặc chưa đầy đủ. Vui lòng chọn lại CV.');
        }
    }
    // Only freshly uploaded paths can be submitted for draft cleanup. Paths from
    // saved records or a previous session must never authorize a Storage delete.
    const sessionUploads = new Set();
    async function upload(file, prefix, kind, state) {
        validateFile(file, kind);
        if (kind === 'pdf') await validatePdf(file);
        const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
        const unique = window.crypto?.randomUUID?.() || Date.now() + '_' + Math.random().toString(36).slice(2);
        const path = prefix + '_' + unique + '_' + safeName;
        const storage = sb.storage.from(bucket);
        const saved = await checked(storage.upload(path, file, { cacheControl: '3600', upsert: false }));
        if (saved?.path !== path || (saved.fullPath != null && saved.fullPath !== bucket + '/' + path)) {
            throw new Error('Không xác nhận được đường dẫn tệp vừa tải. Nội dung chưa được cập nhật.');
        }
        sessionUploads.add(path);
        let url;
        try {
            const result = storage.getPublicUrl(path);
            url = P.safeUrl(result.data?.publicUrl);
            if (result.error || url !== P.config.supabaseUrl + '/storage/v1/object/public/' + bucket + '/' + path) {
                throw new Error('Không lấy được địa chỉ file vừa tải.');
            }
        } catch (error) {
            await removeFiles([path]);
            throw error;
        }
        if (state) state.uploads.add(path);
        return { path, url };
    }
    async function removeFiles(paths) {
        const unique = [...new Set(paths.filter(path => sessionUploads.has(path)))];
        if (!unique.length) return true;
        try {
            await checked(sb.storage.from(bucket).remove(unique), Array.isArray);
            for (const path of unique) { pendingCleanup.delete(path); sessionUploads.delete(path); }
            return true;
        } catch (error) {
            for (const path of unique) pendingCleanup.add(path);
            showToast('Chưa dọn được file: ' + error.message + '. Dùng nút Dọn file chờ để thử lại trong tab này.', 'error');
            return false;
        } finally { syncBusy(); }
    }
    function cleanupDraft(state) { const paths = [...state.uploads]; state.uploads.clear(); return removeFiles(paths); }
    async function pageAction(operation) {
        if (working || active) return; working = true; syncBusy();
        try { await operation(); } catch (error) {
            if (error.uncertain || error.conflict) await refresh();
            showToast('Lỗi: ' + error.message, 'error');
        }
        finally { working = false; syncBusy(); }
    }
    function validateSettings(rows) {
        if (!Array.isArray(rows) || rows.some(row => typeof row?.key !== 'string' ||
            (row.value !== null && typeof row.value !== 'string')) || new Set(rows.map(row => row.key)).size !== rows.length) {
            throw new Error('Dữ liệu cấu hình không hợp lệ. Vui lòng tải lại trang.');
        }
        return rows;
    }
    async function updateSettings(values, state) {
        const source = validateSettings(state ? state.settings : loadedRows('settings'));
        const changes = values.map(({ key, value }) => ({
            key, value, previous: source.find(row => row.key === key)?.value ?? null
        })).filter(row => row.value !== row.previous);
        if (!changes.length) return false;
        return commitEdit('save_portfolio_settings', { p_changes: changes }, state);
    }
    function populateSettings(state, rows, fields) {
        state.settings = validateSettings(rows);
        const values = P.profileSettings(rows);
        state.fields = Object.entries(fields).map(([key, [id, fallback]]) => {
            const input = $(id);
            input.value = values[key] ?? fallback ?? '';
            return { key, input, displayed: input.value.trim() };
        });
    }
    function modifiedFields(state) {
        return state.fields.filter(({ input, displayed }) => input.value.trim() !== displayed)
            .map(({ key, input }) => ({ key, value: input.value.trim() }));
    }
    function openIntroEditor(trigger) {
        const state = beginEditor('Giới thiệu & Chức danh', field('editSubtitle', 'Chức danh') + field('editIntroVi', 'Giới thiệu (Tiếng Việt)', 'textarea') + field('editIntroEn', 'Giới thiệu (English)', 'textarea') + '<p id="introLoadStatus" class="admin-status" role="status">Đang tải nội dung...</p>', trigger);
        if (!state) return;
        $('editSubtitle').value = translations.vi.hero_subtitle || ''; $('editIntroVi').value = translations.vi.hero_intro || ''; $('editIntroEn').value = translations.en.hero_intro || '';
        state.loading = true; syncBusy();
        (async () => {
            try {
                const rows = await checked(sb.from('settings').select('key,value'));
                if (active !== state) return;
                populateSettings(state, rows, {
                    hero_subtitle: ['editSubtitle', P.profile.hero_subtitle],
                    intro_vi: ['editIntroVi', P.profile.intro_vi],
                    intro_en: ['editIntroEn', P.profile.intro_en]
                });
                state.loading = false; $('introLoadStatus').textContent = '';
            } catch (error) { if (active === state) $('introLoadStatus').textContent = 'Không tải được nội dung: ' + error.message + '. Hãy đóng và mở lại cửa sổ.'; }
            finally { if (active === state) syncBusy(); }
        })();
        saveHandler(state, () => {
            const fields = modifiedFields(state);
            if (fields.some(field => !field.value)) throw new Error('Vui lòng giữ lại chức danh và nội dung giới thiệu. Ô trống sẽ làm trang hiện lại bản mặc định.');
            return updateSettings(fields, state);
        });
    }
    function openContactEditor(trigger) {
        const state = beginEditor('Thông tin liên hệ & CV', field('editPhone', 'Số điện thoại', 'tel') + field('editEmail', 'Email', 'email') + field('editFb', 'Link Facebook', 'url') + '<div class="admin-form-group"><label for="editCv">File CV (PDF, tối đa 20 MB)</label><div class="admin-form-row"><input type="text" id="editCv" class="admin-input" readonly><button id="btnUploadCv" type="button" class="admin-save-btn">Tải PDF</button><input type="file" id="cvFileInput" accept="application/pdf" hidden></div><p class="admin-status" id="contactLoadStatus" role="status">Đang tải thông tin...</p></div>', trigger);
        if (!state) return;
        state.loading = true; state.cvPath = ''; syncBusy();
        (async () => {
            try {
                const rows = await checked(sb.from('settings').select('key,value'));
                if (active !== state) return;
                populateSettings(state, rows, {
                    contact_phone: ['editPhone'], contact_email: ['editEmail'], contact_fb: ['editFb'], cv_url: ['editCv', P.profile.cv_url]
                });
                $('contactLoadStatus').textContent = ''; state.loading = false;
            } catch (error) { if (active === state) $('contactLoadStatus').textContent = 'Không tải được dữ liệu: ' + error.message + '. Hãy đóng và mở lại cửa sổ.'; }
            finally { if (active === state) syncBusy(); }
        })();
        $('btnUploadCv').onclick = () => $('cvFileInput').click();
        $('cvFileInput').onchange = async function () {
            if (!this.files.length || state.busy || state.loading || active !== state) return;
            const file = this.files[0]; state.busy = true; syncBusy();
            try {
                const uploaded = await upload(file, 'cv', 'pdf', state);
                if (state.uploads.has(state.cvPath) && await removeFiles([state.cvPath])) state.uploads.delete(state.cvPath);
                state.cvPath = uploaded.path; $('editCv').value = uploaded.url; showToast('Đã tải CV. Bấm Lưu để cập nhật.');
            } catch (error) { showToast('Lỗi tải CV: ' + error.message, 'error'); }
            finally { this.value = ''; state.busy = false; syncBusy(); }
        };
        saveHandler(state, async () => {
            const fields = modifiedFields(state);
            for (const field of fields) {
                const { key, value } = field;
                if (key === 'contact_email' && value && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) throw new Error('Email không hợp lệ.');
                if (key === 'contact_phone' && value && !/^\+?\d{7,15}$/.test(value.replace(/[\s().-]/g, ''))) throw new Error('Số điện thoại không hợp lệ.');
                if (key === 'contact_fb') field.value = validUrl(value, 'Link Facebook', true);
                if (key === 'cv_url' && (!state.cvPath || !P.safeUrl(value))) throw new Error('Hãy tải lại tệp PDF.');
            }
            if (!await updateSettings(fields, state)) return false;
            if (state.cvPath) {
                state.uploads.delete(state.cvPath);
                sessionUploads.delete(state.cvPath);
            }
        });
    }
    const skillKeys = ['title_en', 'title_vi', 'icon_class', 'desc_vi', 'desc_en'];
    function matchSkill(query, original) {
        query = query.eq('id', original.id);
        for (const key of skillKeys) {
            query = original[key] == null ? query.is(key, null) : query.eq(key, original[key]);
        }
        return query.select('id');
    }
    function confirmedSkill(id) {
        return rows => {
            if (Array.isArray(rows) && rows.length === 0) throw conflict();
            return matchesIds(rows, [id]);
        };
    }
    function openSkillEditor(id, element, trigger) {
        const state = beginEditor(id ? 'Sửa Kỹ Năng' : 'Thêm Kỹ Năng',
            field('skillTitleVi', 'Tên kỹ năng (tiếng Việt)') + field('skillTitle', 'Tên kỹ năng (tiếng Anh)') +
            field('skillIcon', 'Biểu tượng (ví dụ fas fa-camera)') + field('skillDescVi', 'Mô tả (tiếng Việt)', 'textarea') +
            field('skillDescEn', 'Mô tả (tiếng Anh)', 'textarea'), trigger);
        if (!state) return;
        const original = id ? getLoadedRow('skill_items', id) : null;
        if (element) {
            const title = element.querySelector('h3');
            $('skillTitle').value = title?.dataset.en ?? title?.textContent ?? '';
            $('skillTitleVi').value = title?.dataset.vi ?? '';
            $('skillIcon').value = element.querySelector('.skill-icon')?.className.replace(/\bskill-icon\b/g, '').trim() || 'fas fa-star';
            $('skillDescVi').value = element.querySelector('p')?.dataset.vi || '';
            $('skillDescEn').value = element.querySelector('p')?.dataset.en || '';
        }
        function values() {
            return {
                title_en: $('skillTitle').value.trim(), title_vi: $('skillTitleVi').value.trim(),
                icon_class: $('skillIcon').value.trim() || 'fas fa-star',
                desc_vi: $('skillDescVi').value.trim(), desc_en: $('skillDescEn').value.trim()
            };
        }
        const displayed = values();
        saveHandler(state, async () => {
            const data = values();
            if (!data.title_en && !data.title_vi) throw new Error('Vui lòng nhập tên kỹ năng.');
            if (!/^(?:fa[a-z-]*)(?:\s+fa[a-z0-9-]*)*$/i.test(data.icon_class)) throw new Error('Biểu tượng phải gồm các class Font Awesome, ví dụ fas fa-camera.');
            if (!data.title_en) data.title_en = data.title_vi;
            if (original) {
                // Renaming a built-in English title would also remove the displayed translations.
                const renamed = data.title_en !== displayed.title_en;
                const changes = Object.fromEntries(skillKeys.filter(key => data[key] !== displayed[key] ||
                    (renamed && data[key] !== (original[key] ?? ''))).map(key => [key, data[key]]));
                if (!Object.keys(changes).length) return false;
                await checked(matchSkill(sb.from('skill_items').update(changes), original), confirmedSkill(id), true);
            } else {
                data.sort_order = await nextOrder('skill_items');
                await checked(sb.from('skill_items').insert(data).select('id').single(), row => row?.id != null, true);
            }
        });
    }
    async function nextOrder(table) {
        const rows = await checked(sb.from(table).select('sort_order').order('sort_order', { ascending: false, nullsFirst: false }).limit(1));
        if (!Array.isArray(rows)) throw new Error('Chưa đọc được thứ tự hiện tại.');
        return rows?.length ? (Number(rows[0].sort_order) || 0) + 1 : 0;
    }
    function openExpEditor(id, element, trigger) {
        const cvKey = element?.dataset.cvKey;
        const state = beginEditor(element ? 'Sửa kinh nghiệm' : 'Thêm kinh nghiệm',
            field('expCompany', 'Tên công ty hoặc thương hiệu') + field('expYear', 'Thời gian') + (cvKey ? field('expYearEn', 'Thời gian (tiếng Anh)') : '') +
            field('expRoleVi', 'Vai trò (tiếng Việt)', 'textarea', 2) + field('expRoleEn', 'Vai trò (tiếng Anh)', 'textarea', 2) +
            (cvKey ? '<div class="admin-form-group"><label class="admin-visibility"><input type="checkbox" id="expHidden"> Ẩn mục này trên portfolio</label></div>' : '') +
            '<div class="admin-form-group"><label>Các link dự án</label><div class="admin-link-editor"><input type="text" id="expLinkTitle" class="admin-input" placeholder="Tên dự án (tiếng Việt)" aria-label="Tên dự án (tiếng Việt)">' +
            '<input type="text" id="expLinkTitleEn" class="admin-input" placeholder="Tên dự án (tiếng Anh)" aria-label="Tên dự án (tiếng Anh)">' +
            '<input type="url" id="expLinkUrl" class="admin-input" placeholder="https://..." aria-label="Link dự án"><button type="button" class="admin-save-btn" id="btnChooseExpPreview">Ảnh xem trước</button><input type="file" id="expLinkPreviewFile" accept="image/jpeg,image/png,image/webp,image/gif,image/avif" hidden><button type="button" class="admin-save-btn" id="btnAddExpLink">Thêm link</button></div><p id="expLinkPreviewStatus" class="admin-status" role="status"></p><div id="expLinksList"></div></div>' +
            (element?.dataset.cvEdited ? '<button type="button" id="expReset" class="admin-save-btn">Khôi phục nội dung ban đầu</button>' : ''), trigger);
        if (!state) return;
        let original = null;
        let cvSource;
        let previousLinks = [];
        Object.assign(state, { links: [], editKey: null, file: null, previewUrl: '', previewPath: '' });
        if (element) {
            const year = element.querySelector('.year');
            $('expCompany').value = element.querySelector('h3')?.textContent || ''; $('expYear').value = year?.dataset.vi ?? year?.textContent ?? '';
            const role = element.querySelector('.role')?.dataset;
            const omittedRole = !role && id ? projectDetails(originalExperience(id)) : null;
            $('expRoleVi').value = role?.vi ?? omittedRole?.role_vi ?? '';
            $('expRoleEn').value = role?.en ?? omittedRole?.role_en ?? '';
            if (cvKey) {
                $('expYearEn').value = year?.dataset.en || '';
                $('expHidden').checked = element.dataset.cvHidden === 'true';
                const saved = state.settings?.find(row => row?.key === cvKey)?.value;
                if (saved) {
                    // Keep all stored links and extra metadata, including items omitted from public rendering.
                    try { cvSource = JSON.parse(saved); } catch (_) { /* Handled below. */ }
                    if (typeof cvSource?.company !== 'string' || !cvSource.company.trim()
                        || typeof cvSource.role_vi !== 'string' || !cvSource.role_vi.trim()
                        || !Array.isArray(cvSource.links) || cvSource.links.some(link =>
                            typeof link?.title !== 'string' || !link.title.trim() || typeof link.url !== 'string')) {
                        $('expLinkPreviewStatus').textContent = 'Dữ liệu kinh nghiệm đã lưu không hợp lệ. Hãy kiểm tra lại trước khi sửa.';
                        state.loading = true; syncBusy(); return;
                    }
                    state.links = cvSource.links.map((link, index) => ({
                        key: 'cv_' + index, source: link, title: link.title, title_en: link.title_en ?? '',
                        url: link.url, preview_image: storedMediaUrl(link.preview_image)
                    }));
                } else {
                    state.links = Array.from(element.querySelectorAll('.bento-project-link'), (link, index) => {
                        const title = link.querySelector('span');
                        return { key: 'cv_' + index, title: title.dataset.vi ?? title.textContent, title_en: title.dataset.en || '',
                            url: link.href, preview_image: storedMediaUrl(link.dataset.previewImage) };
                    });
                }
                renderLinks();
                if ($('expReset')) $('expReset').onclick = () => {
                    if (!window.confirm('Khôi phục mục này về nội dung ban đầu? Các chỉnh sửa và link đã thêm cho mục này sẽ bị xóa.')) return;
                    state.reset = true;
                    $('adminModalSave').click();
                };
            }
        }
        function formValues() {
            const data = { company: $('expCompany').value.trim(), year: $('expYear').value.trim(),
                role_vi: $('expRoleVi').value.trim(), role_en: $('expRoleEn').value.trim() };
            if (cvKey) {
                data.year_en = $('expYearEn').value.trim();
                data.hidden = $('expHidden').checked;
                data.links = state.links.map(({ source, title, title_en, url, preview_image }) => ({ ...source, title, title_en, url, preview_image }));
            }
            return data;
        }
        const initial = formValues();
        function checkCompany(value) {
            const normalize = name => name.trim().normalize('NFC').replace(/\s+/g, ' ').toLowerCase();
            if (normalize(value) === normalize(initial.company)) return;
            if (staleTables.has('experience_items') || staleTables.has('settings')) {
                throw new Error('Chưa tải đủ danh sách công ty để kiểm tra trùng tên. Hãy thử tải lại trước khi đổi tên hoặc thêm mục.');
            }
            const duplicate = Array.from(document.querySelectorAll('#experienceGrid .bento-card')).some(other => {
                if ((cvKey && other.dataset.cvKey === cvKey) || (id && other.dataset.id === String(id))) return false;
                return normalize(other.querySelector('h3').textContent) === normalize(value);
            });
            if (duplicate) throw new Error('Tên thương hiệu đã có trong phần kinh nghiệm. Vui lòng chọn tên khác.');
        }
        function resetLinkDraft() {
            state.editKey = null; state.file = null; state.previewUrl = ''; state.previewPath = '';
            $('expLinkTitleEn').value = '';
            $('expLinkTitle').value = ''; $('expLinkUrl').value = ''; $('expLinkPreviewFile').value = ''; $('expLinkPreviewStatus').textContent = ''; $('btnAddExpLink').textContent = 'Thêm link';
        }
        function stageLink() {
            const title = $('expLinkTitle').value.trim(), rawUrl = $('expLinkUrl').value.trim();
            const title_en = $('expLinkTitleEn').value.trim();
            if (!title && !title_en && !rawUrl && !state.file && !state.editKey) return null;
            const existing = state.links.find(link => link.key === state.editKey);
            if ((!title && (!existing || existing.title)) || !rawUrl) throw new Error('Vui lòng nhập đủ tên và link dự án đang chỉnh sửa.');
            const url = validUrl(rawUrl, 'Link dự án');
            return { title, title_en, url: existing?.url === rawUrl ? existing.url : url };
        }
        async function commitLink() {
            const draft = stageLink(); if (!draft) return;
            let preview = { url: state.previewUrl, path: state.previewPath };
            if (state.file) { preview = await upload(state.file, 'preview', 'image', state); state.file = null; state.previewUrl = preview.url; state.previewPath = preview.path; }
            const existing = state.links.find(link => link.key === state.editKey);
            if (existing) Object.assign(existing, draft, { preview_image: preview.url, uploadedPath: preview.path });
            else state.links.push({ ...draft, key: 'new_' + Math.random().toString(36).slice(2), preview_image: preview.url, uploadedPath: preview.path });
            resetLinkDraft(); renderLinks();
        }
        function renderLinks() {
            const list = $('expLinksList'); list.replaceChildren();
            state.links.forEach((link, index) => {
                const row = document.createElement('div'); row.className = 'admin-link-row'; row.dataset.key = link.key;
                const copy = document.createElement('div'); copy.className = 'admin-link-copy';
                const title = document.createElement('strong'); title.textContent = link.title || link.title_en || 'Link dự án';
                const anchor = document.createElement('a'); anchor.textContent = link.url; const safe = P.safeUrl(link.url);
                if (safe) { anchor.href = safe; anchor.target = '_blank'; anchor.rel = 'noopener noreferrer'; }
                copy.append(title, anchor); row.appendChild(copy);
                const actions = document.createElement('div'); actions.className = 'admin-link-actions';
                function action(label, className, callback, disabled = false) {
                    const button = document.createElement('button'); button.type = 'button'; button.className = 'admin-item-btn ' + className; button.textContent = label;
                    button.dataset.boundary = String(disabled); button.disabled = disabled || state.busy; button.setAttribute('aria-label', label + ' ' + title.textContent); button.onclick = callback; actions.appendChild(button);
                }
                action('↑', 'admin-item-up', () => { if (state.busy || index === 0) return; [state.links[index - 1], state.links[index]] = [link, state.links[index - 1]]; renderLinks(); }, index === 0);
                action('↓', 'admin-item-down', () => { if (state.busy || index === state.links.length - 1) return; [state.links[index + 1], state.links[index]] = [link, state.links[index + 1]]; renderLinks(); }, index === state.links.length - 1);
                action('Sửa', 'admin-item-edit', async () => {
                    if (state.busy || state.editKey === link.key) return;
                    try {
                        // Keep every previous draft on its own stable entry before selecting another.
                        if (state.editKey !== link.key && stageLink()) { state.busy = true; syncBusy(); await commitLink(); }
                        state.editKey = link.key; state.file = null; state.previewUrl = link.preview_image || ''; state.previewPath = link.uploadedPath || '';
                        $('expLinkTitle').value = link.title; $('expLinkUrl').value = link.url; $('expLinkPreviewFile').value = '';
                        $('expLinkTitleEn').value = link.title_en;
                        $('expLinkPreviewStatus').textContent = state.previewUrl ? 'Đã có ảnh xem trước.' : ''; $('btnAddExpLink').textContent = 'Cập nhật link';
                    } catch (error) { showToast(error.message, 'error'); }
                    finally { state.busy = false; syncBusy(); }
                });
                action('Xóa', 'admin-item-delete', () => {
                    if (state.busy) return;
                    state.links = state.links.filter(item => item !== link); if (state.editKey === link.key) resetLinkDraft(); renderLinks();
                });
                row.appendChild(actions); list.appendChild(row);
            });
        }
        $('btnChooseExpPreview').onclick = () => $('expLinkPreviewFile').click();
        $('expLinkPreviewFile').onchange = function () {
            if (state.busy || state.loading || !this.files.length) return;
            try { validateFile(this.files[0], 'image'); state.file = this.files[0]; $('expLinkPreviewStatus').textContent = 'Đã chọn: ' + state.file.name; }
            catch (error) { showToast(error.message, 'error'); }
            this.value = '';
        };
        $('btnAddExpLink').onclick = async () => {
            if (state.busy || state.loading) return; state.busy = true; syncBusy();
            try { if (!stageLink()) throw new Error('Vui lòng nhập tên và link dự án.'); await commitLink(); }
            catch (error) { showToast(error.message, 'error'); }
            finally { state.busy = false; syncBusy(); }
        };
        if (id) {
            state.loading = true; syncBusy(); $('expLinkPreviewStatus').textContent = 'Đang tải các link dự án...';
            (async () => {
                try {
                    original = originalExperience(id);
                    // Load every link, including unavailable videos and duplicates hidden on the public page.
                    const rows = await checked(sb.from('album_items').select('id,url,file_path,sort_order')
                        .eq('experience_id', id).eq('type', 'text_link').order('sort_order').order('id'));
                    if (active !== state) return;
                    if (!Array.isArray(rows) || rows.some(row => !Number.isSafeInteger(row?.id)
                        || typeof row.url !== 'string' || (row.file_path !== null && typeof row.file_path !== 'string')
                        || (row.sort_order != null && !Number.isInteger(row.sort_order)))
                        || new Set(rows.map(row => row.id)).size !== rows.length) {
                        throw new Error('Danh sách dự án không đầy đủ hoặc không hợp lệ');
                    }
                    previousLinks = linkSnapshot(rows);
                    state.links = previousLinks.map(row => {
                        let metadata;
                        try { metadata = JSON.parse(row.file_path); } catch (_) { /* Legacy paths are plain text. */ }
                        if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
                            metadata = row.file_path ? { legacy_file_path: row.file_path } : {};
                        }
                        const titles = P.projectTitles(row, metadata);
                        return { id: row.id, key: 'id_' + row.id, title: titles.vi, title_en: titles.en,
                            url: row.url || '', preview_image: storedMediaUrl(metadata.preview_image),
                            original: row, metadata, titles };
                    });
                    state.loading = false; $('expLinkPreviewStatus').textContent = ''; renderLinks();
                } catch (error) { if (active === state) $('expLinkPreviewStatus').textContent = 'Không tải được link: ' + error.message + '. Hãy đóng và mở lại cửa sổ.'; }
                finally { if (active === state) syncBusy(); }
            })();
        }
        function linkFilePath(link) {
            const { original: row, metadata = {}, titles } = link;
            if (!row) return JSON.stringify({ title: link.title, title_en: link.title_en, preview_image: link.preview_image || '' });
            const next = { ...metadata };
            const titleChanged = link.title !== titles.vi || link.title_en !== titles.en;
            // A different URL can stop matching the bundled captions. Preserve what the editor showed.
            const destination = P.projectTitles({ ...row, url: link.url }, metadata);
            if (titleChanged || destination.vi !== titles.vi || destination.en !== titles.en) {
                next.title = link.title;
                next.title_en = link.title_en;
            } else if (!link.uploadedPath) {
                return row.file_path;
            }
            if (link.uploadedPath) next.preview_image = link.preview_image;
            return JSON.stringify(next);
        }
        saveHandler(state, async () => {
            if (cvKey && state.reset) {
                state.reset = false;
                checkCompany({ cv_eyeplus: 'Eyeplus Media', cv_vfc: 'VFC' }[cvKey]);
                return updateSettings([{ key: cvKey, value: '' }], state);
            }
            if (!$('expCompany').value.trim() || !$('expRoleVi').value.trim()) throw new Error('Vui lòng nhập tên thương hiệu và vai trò tiếng Việt.');
            checkCompany($('expCompany').value);
            await commitLink();
            for (const link of state.links) validUrl(link.url, 'Link dự án');
            const data = formValues();
            if (cvKey) {
                if (JSON.stringify(data) === JSON.stringify(initial)) return false;
                await updateSettings([{ key: cvKey, value: JSON.stringify({ ...cvSource, ...data }) }], state);
            } else {
                const changes = Object.fromEntries(Object.entries(data).filter(([key, value]) => !original || initial[key] !== value));
                // A rename or role edit can disable the legacy caption mapping. Keep its other displayed fields.
                if (original?.role_vi === 'Video Creator' && original.role_en === 'Video Creator'
                    && ('company' in changes || 'role_vi' in changes || 'role_en' in changes || changes.year === '2024 - 2025')) {
                    for (const [key, value] of Object.entries(data)) {
                        if (initial[key] !== String(original[key] ?? '').trim()) changes[key] = value;
                    }
                }
                const reordered = previousLinks.length !== state.links.length ||
                    state.links.some((link, index) => link.id !== previousLinks[index].id);
                const nextLinks = state.links.map((link, index) => ({
                    id: link.id ?? null, url: link.url, file_path: linkFilePath(link),
                    sort_order: reordered ? index : link.original.sort_order
                }));
                if (!Object.keys(changes).length && JSON.stringify(previousLinks) === JSON.stringify(nextLinks)) return false;
                await commitEdit('save_portfolio_experience', {
                    p_action: 'save', p_original: original, p_links: previousLinks, p_changes: changes, p_next_links: nextLinks
                }, state);
            }
            for (const link of state.links) {
                state.uploads.delete(link.uploadedPath);
                sessionUploads.delete(link.uploadedPath);
            }
        });
    }
    function matchesIds(rows, ids) {
        if (!Array.isArray(rows) || rows.length !== ids.length) return false;
        const expected = new Set(ids.map(String));
        return rows.every(row => row?.id != null && expected.delete(String(row.id)));
    }
    async function deleteExperience(element) {
        const id = element.dataset.id;
        if (!id || !window.confirm('Xóa mốc kinh nghiệm và các link dự án? Ảnh/video trong album sẽ được giữ lại.')) return;
        await pageAction(async () => {
            const links = loadedRows('project_links').filter(row => String(row.experience_id) === id);
            await commitEdit('save_portfolio_experience', {
                p_action: 'delete', p_original: originalExperience(id), p_links: linkSnapshot(links),
                p_changes: {}, p_next_links: []
            });
            if (await refresh()) showToast('Đã xóa kinh nghiệm.');
        });
    }
    const albumFields = ['type', 'file_path', 'url'];
    const albumColumns = 'id,' + albumFields.join(',');
    function matchesAlbumItem(rows, expected) {
        return Array.isArray(rows) && rows.length === 1 && rows[0]?.id != null
            && (expected.id == null || String(rows[0].id) === String(expected.id))
            && albumFields.every(key => rows[0][key] === expected[key]);
    }
    async function deleteAlbumItem(element) {
        const id = element.dataset.id;
        if (!id || !window.confirm('Gỡ ảnh/video này khỏi album? Tệp gốc vẫn được lưu và có thể truy cập bằng đường dẫn trực tiếp.')) return;
        await pageAction(async () => {
            const row = getLoadedRow('album_items', id);
            if (!element.isConnected || row.id == null || row.type === 'text_link' || albumFields.some(key => row[key] === undefined)) throw conflict();
            let query = sb.from('album_items').delete().eq('id', id);
            for (const key of albumFields) query = row[key] === null ? query.is(key, null) : query.eq(key, row[key]);
            try {
                await checked(query.select(albumColumns), rows => matchesAlbumItem(rows, row), true);
            } catch (error) {
                if (error.uncertain) error.message = 'Chưa xác nhận được việc gỡ ảnh/video. Hãy kiểm tra album trước khi thử lại.';
                throw error;
            }
            // Other entries (including CV cards and link previews) may use the same object.
            element.remove();
            if (await refresh()) showToast('Đã gỡ ảnh/video khỏi album. Tệp gốc vẫn được giữ lại.');
        });
    }
    async function insertAlbumItem(item) {
        try {
            await checked(sb.from('album_items').insert(item).select(albumColumns), rows => matchesAlbumItem(rows, item), true);
            return 'saved';
        } catch (error) {
            if (error.definite) {
                await removeFiles([item.file_path]);
                throw error;
            }
        }
        // Never delete the upload or replay an INSERT if its response could have been lost.
        try {
            const rows = await checked(sb.from('album_items').select(albumColumns).eq('file_path', item.file_path));
            if (matchesAlbumItem(rows, item)) return 'recovered';
        } catch (_) { /* The caller will stop the batch and refresh the album. */ }
        return 'unknown';
    }
    async function uploadMedia(fileList) {
        const files = Array.from(fileList); if (!files.length) return;
        await pageAction(async () => {
            let uploaded = 0, order = await nextOrder('album_items'), warning = '';
            const failures = [];
            $('adminProgressFill').style.width = '0%';
            $('adminProgressText').textContent = 'Đã xử lý 0/' + files.length + ' file';
            progress.style.display = 'flex';
            try {
                for (let index = 0; index < files.length; index++) {
                    const file = files[index];
                    try {
                        const stored = await upload(file, 'album', 'media');
                        const result = await insertAlbumItem({ type: file.type.startsWith('video/') ? 'video' : 'image',
                            url: stored.url, file_path: stored.path, sort_order: order, category: 'all' });
                        sessionUploads.delete(stored.path);
                        if (result !== 'unknown') { uploaded++; order++; }
                        if (result !== 'saved') {
                            warning = result === 'recovered'
                                ? 'Đã kiểm tra lại và xác nhận ' + file.name + ' có trong album.'
                                : 'Chưa xác nhận được ' + file.name + '. Hãy kiểm tra album trước khi tải lại.';
                            const remaining = files.length - index - 1;
                            if (remaining) warning += ' Đã dừng, còn ' + remaining + ' tệp chưa xử lý.';
                        }
                    } catch (error) { failures.push(file.name + ': ' + error.message); }
                    $('adminProgressFill').style.width = Math.round((index + 1) / files.length * 100) + '%';
                    $('adminProgressText').textContent = 'Đã xử lý ' + (index + 1) + '/' + files.length + ' file';
                    if (warning) break;
                }
                if ((uploaded || warning) && !(await refresh())) {
                    if (warning) showToast(warning + ' Chưa cập nhật được giao diện. Hãy tải lại trang.', 'error');
                    return;
                }
                const summary = 'Đã xác nhận ' + uploaded + '/' + files.length + ' tệp trong album.';
                const details = failures.length > 1 ? failures.length + ' tệp bị lỗi. ' + failures[0] : failures[0];
                showToast([summary, warning, details].filter(Boolean).join(' '), uploaded < files.length ? 'error' : 'success');
            } finally { progress.style.display = 'none'; }
        });
    }
    function editButton(parent, label, icon, callback) {
        if (!parent || parent.querySelector(':scope > .admin-edit-btn')) return;
        parent.style.position = 'relative';
        const button = document.createElement('button'); button.className = 'admin-edit-btn'; button.dataset.adminTable = 'settings'; button.title = label; button.setAttribute('aria-label', label);
        button.innerHTML = iconMarkup(icon);
        button.onclick = e => { e.stopPropagation(); if (!working && !active?.busy) callback(button); }; parent.appendChild(button);
    }
    function itemControls(element, edit, remove) {
        if (element.querySelector(':scope > .admin-item-controls')) return;
        element.style.position = 'relative';
        const controls = document.createElement('div'); controls.className = 'admin-item-controls';
        const drag = document.createElement('span'); drag.className = 'admin-drag-handle'; drag.textContent = '⠿'; drag.title = 'Kéo để sắp xếp'; drag.setAttribute('aria-hidden', 'true'); controls.appendChild(drag);
        for (const [direction, label] of [[-1, 'Đưa lên trước'], [1, 'Đưa xuống sau']]) {
            const orderButton = document.createElement('button'); orderButton.className = 'admin-item-btn admin-order-btn'; orderButton.textContent = direction < 0 ? '↑' : '↓'; orderButton.setAttribute('aria-label', label); orderButton.title = label;
            orderButton.onclick = e => { e.stopPropagation(); pageAction(async () => {
                const grid = element.parentElement, sibling = direction < 0 ? element.previousElementSibling : element.nextElementSibling;
                if (!sibling?.dataset.id) return;
                if (direction < 0) sibling.before(element); else sibling.after(element);
                const table = grid.id === 'experienceGrid' ? 'experience_items' : grid.id === 'skillsGrid' ? 'skill_items' : 'album_items';
                await persistOrder(grid, table);
            }); }; controls.appendChild(orderButton);
        }
        if (edit) {
            const button = document.createElement('button'); button.className = 'admin-item-btn admin-item-edit'; button.title = 'Sửa'; button.setAttribute('aria-label', 'Sửa mục'); button.innerHTML = iconMarkup('edit');
            button.onclick = e => { e.stopPropagation(); if (!working && !active) edit(button); }; controls.appendChild(button);
        }
        const button = document.createElement('button'); button.className = 'admin-item-btn admin-item-delete'; button.title = 'Xóa'; button.setAttribute('aria-label', 'Xóa mục'); button.innerHTML = iconMarkup('remove');
        button.onclick = e => { e.stopPropagation(); if (!working && !active) remove(); }; controls.appendChild(button); element.appendChild(controls);
    }
    async function persistOrder(grid, table) {
        const rows = loadedRows(table);
        const ids = [...grid.children].filter(item => item.dataset.id).map(item => getLoadedRow(table, item.dataset.id).id);
        try {
            await commitEdit('reorder_portfolio_items', {
                p_table: table, p_before: rows.map(row => ({ id: row.id, sort_order: row.sort_order ?? null })), p_ids: ids
            });
        } catch (error) {
            if (!error.uncertain && !error.conflict) await refresh();
            throw error;
        }
        if (!await refresh()) return;
        const actual = [...grid.children].filter(item => item.dataset.id).map(item => item.dataset.id);
        if (actual.length !== ids.length || actual.some((id, i) => id !== String(ids[i]))) {
            throw new Error('Thứ tự hiển thị khác lần lưu vừa rồi. Hãy kiểm tra lại danh sách.');
        }
        if (table === 'album_items') window.dispatchEvent(new Event('albumOrderChanged'));
        showToast('Đã lưu thứ tự.');
    }
    function setupGrid(sectionId, gridId, itemSelector, table, label, add, attach) {
        const section = $(sectionId), grid = $(gridId); if (!section || !grid) return;
        section.dataset.adminTable = table;
        if (!section.querySelector('.admin-add-btn')) {
            const controls = document.createElement('div'); controls.className = 'admin-album-controls';
            const button = document.createElement('button'); button.className = 'admin-add-btn'; button.textContent = label;
            button.onclick = () => { if (!working && !active) add(button); }; controls.appendChild(button);
            section.querySelector('.section-title')?.after(controls);
        }
        const attachAll = () => { grid.querySelectorAll(itemSelector).forEach(attach); }; attachAll();
        if (!observedGrids.has(grid)) {
            new MutationObserver(() => { attachAll(); syncBusy(); }).observe(grid, { childList: true });
            observedGrids.add(grid);
        }
        if (window.Sortable && !sortables.has(grid)) {
            sortables.set(grid, Sortable.create(grid, {
                draggable: itemSelector,
                animation: 150, delay: 200, delayOnTouchOnly: true, handle: '.admin-drag-handle', filter: 'button,a,input', preventOnFilter: false,
                onMove: event => event.related.dataset.source !== 'cv',
                onEnd: () => pageAction(() => persistOrder(grid, table))
            }));
        }
    }
    function setupAll() {
        editButton(document.querySelector('.hero-content'), 'Chỉnh sửa giới thiệu', 'edit', openIntroEditor);
        editButton(document.querySelector('.hero-image'), 'Thay đổi ảnh đại diện', 'camera', () => {
            const input = document.createElement('input'); input.type = 'file'; input.accept = 'image/jpeg,image/png,image/webp,image/gif,image/avif';
            input.onchange = () => {
                if (!input.files.length) return; const file = input.files[0]; input.value = '';
                pageAction(async () => {
                    let stored;
                    try {
                        stored = await upload(file, 'hero', 'image');
                        await updateSettings([{ key: 'hero_image_url', value: stored.url }]);
                        sessionUploads.delete(stored.path);
                    } catch (error) {
                        if (stored && !error.uncertain) await removeFiles([stored.path]);
                        else if (stored) sessionUploads.delete(stored.path);
                        throw error;
                    }
                    if (await refresh()) showToast('Đã thay đổi ảnh đại diện.');
                });
            }; input.click();
        });
        editButton(document.querySelector('.contact-container'), 'Chỉnh sửa thông tin liên hệ', 'edit', openContactEditor);
        document.querySelectorAll('#experienceGrid [data-cv-key]').forEach(card => {
            if (card.hidden) {
                card.hidden = false;
                const status = document.createElement('small');
                status.textContent = card.dataset.cvDuplicate
                    ? 'Đang ẩn vì trùng tên với một mục kinh nghiệm khác.'
                    : 'Đang ẩn trên portfolio';
                card.prepend(status);
            }
            editButton(card, 'Chỉnh sửa ' + card.querySelector('h3').textContent, 'edit', button => openExpEditor(null, card, button));
        });
        setupGrid('experience', 'experienceGrid', '.bento-card[data-id]', 'experience_items', 'Thêm Kinh Nghiệm', button => openExpEditor(null, null, button), element => itemControls(element, button => openExpEditor(element.dataset.id, element, button), () => deleteExperience(element)));
        setupGrid('skills', 'skillsGrid', '.skill-card', 'skill_items', 'Thêm Kỹ Năng', button => openSkillEditor(null, null, button), element => itemControls(element, button => openSkillEditor(element.dataset.id, element, button), () => {
            if (!element.dataset.id || !window.confirm('Xóa kỹ năng này? Hành động này không thể hoàn tác.')) return;
            pageAction(async () => {
                const original = getLoadedRow('skill_items', element.dataset.id);
                await checked(matchSkill(sb.from('skill_items').delete(), original), confirmedSkill(original.id), true);
                if (await refresh()) showToast('Đã xóa kỹ năng.');
            });
        }));
        setupGrid('album', 'albumGrid', '.masonry-item', 'album_items', 'Thêm ảnh/video', () => {
            const input = document.createElement('input'); input.type = 'file'; input.multiple = true; input.accept = 'image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime,video/ogg';
            input.onchange = () => { const files = Array.from(input.files); input.value = ''; uploadMedia(files); }; input.click();
        }, element => itemControls(element, null, () => deleteAlbumItem(element)));
        syncBusy();
    }
    window.addEventListener('dynamicDataLoaded', event => {
        if (event.detail) updateStaleTables(event.detail);
        setupAll();
    });
    window.addEventListener('albumLoaded', setupAll);
    setupAll();
})();
