// Shared configuration and small browser utilities.
(function () {
    'use strict';

    const config = Object.freeze({
        supabaseUrl: 'https://ppzosahycxznuxeerfts.supabase.co',
        supabaseKey: 'sb_publishable_ff32PbO6HnaGMkqmEXP_WA_pPc4TMNn',
        mediaBucket: 'media',
        adminSessionKey: 'ngoc-portfolio-session'
    });

    // Read the static hero once, before language changes or saved settings replace it.
    const profile = Object.freeze({
        hero_subtitle: document.querySelector('[data-i18n="hero_subtitle"]')?.textContent.trim() || '',
        intro_vi: document.querySelector('[data-i18n="hero_intro"]')?.textContent.trim() || '',
        intro_en: 'Hi, I\'m Hà Ngọc — a Digital Creator, VJ, and freelance Actress. My passion lies in breathing life into brand stories, connecting them with audiences in the most natural and creative ways. Combining a sharp mindset for content with confidence on camera, I can handle end-to-end Social Media projects — from brainstorming and scripting to on-screen performance. Professionalism and adaptability are the core values I bring to every collaboration.',
        cv_url: 'Nguyen-Ha-Ngoc-CV.pdf?v=20261227'
    });

    function profileSettings(rows) {
        const values = Object.create(null);
        for (const { key, value } of rows || []) {
            if (typeof key !== 'string') continue;
            values[key] = typeof value === 'string' ? value.trim() : '';
        }
        // Download parameters and page fragments still point to the retired file.
        const savedCV = safeUrl(values.cv_url);
        if (savedCV.split(/[?#]/, 1)[0] === config.supabaseUrl + '/storage/v1/object/public/media/cv_1784604346822.pdf') {
            values.cv_url = profile.cv_url;
        }
        return values;
    }

    function safeUrl(value, { allowRelative = false } = {}) {
        if (typeof value !== 'string') return '';
        const input = value.trim();
        if (!input || /[\u0000-\u001f\u007f]/.test(input)) return '';
        try {
            const url = allowRelative ? new URL(input, document.baseURI) : new URL(input);
            if (!['https:', 'http:'].includes(url.protocol)) return '';
            return url.href;
        } catch (_) {
            return '';
        }
    }

    // The bundled captions are tied to the original video, not tracking parameters.
    // An explicit translation (including an intentionally empty one) takes precedence.
    function projectTitles(row, metadata) {
        const vi = typeof metadata?.title === 'string' ? metadata.title : '';
        if (typeof metadata?.title_en === 'string') return { vi, en: metadata.title_en };
        const original = window.PortfolioBackup?.project_links?.find(item => String(item.id) === String(row.id));
        if (original?.titles && original.titles.source === vi) {
            const url = safeUrl(row.url);
            if (url && original.url === url.split(/[?#]/, 1)[0]) return { vi: original.titles.vi, en: original.titles.en };
        }
        return { vi, en: '' };
    }

    function escapeHtml(value) {
        return String(value ?? '').replace(/[&<>"']/g, char => ({
            '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
        }[char]));
    }

    function getPreference(key, fallback = '') {
        try { return localStorage.getItem(key) ?? fallback; } catch (_) { return fallback; }
    }

    function setPreference(key, value) {
        try { localStorage.setItem(key, value); } catch (_) { /* Preferences are optional. */ }
    }

    function getLanguage() {
        const saved = getPreference('portfolioLang');
        if (saved === 'vi' || saved === 'en') return saved;
        const preferred = navigator.languages?.length ? navigator.languages : [navigator.language];
        for (const locale of preferred) {
            const language = locale?.split('-')[0].toLowerCase();
            if (language === 'vi' || language === 'en') return language;
        }
        return 'en';
    }

    const dialogs = [];
    let previousOverflow = '';
    const inertState = new Map();

    function syncBackground() {
        // Recompute from original states so nested dialogs restore the outer dialog correctly.
        for (const [element, inert] of inertState) element.inert = inert;
        const top = dialogs.at(-1);
        if (!top) {
            inertState.clear();
            document.body.style.overflow = previousOverflow;
            return;
        }
        for (const element of document.body.children) {
            if (element === top.element || element.contains(top.element) || ['SCRIPT', 'STYLE', 'LINK'].includes(element.tagName) || ['status', 'alert'].includes(element.getAttribute('role'))) continue;
            if (!inertState.has(element)) inertState.set(element, Boolean(element.inert));
            element.inert = true;
        }
        top.element.inert = false;
    }

    function focusableElements(element) {
        return [...element.querySelectorAll('a[href], button, input, select, textarea, iframe, video[controls], audio[controls], [tabindex]')]
            .filter(node => {
                if (node.disabled || node.tabIndex < 0 || node.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
                for (let current = node; current && current !== element.parentElement; current = current.parentElement) {
                    const style = getComputedStyle(current);
                    if (style.display === 'none' || style.visibility === 'hidden') return false;
                }
                return true;
            });
    }

    function createDialog(element, { onClose, canClose = () => true, display = 'flex' } = {}) {
        if (!element) throw new Error('Dialog element is required.');
        let trigger = null;
        let opened = false;
        if (!element.hasAttribute('role')) element.setAttribute('role', 'dialog');
        element.setAttribute('aria-modal', 'true');
        element.setAttribute('aria-hidden', 'true');
        if (!element.hasAttribute('tabindex')) element.tabIndex = -1;

        const controller = {
            element,
            isOpen: () => opened,
            open(source = document.activeElement) {
                if (opened) return;
                trigger = source;
                opened = true;
                if (dialogs.length === 0) previousOverflow = document.body.style.overflow;
                element.hidden = false;
                element.style.display = display;
                element.setAttribute('aria-hidden', 'false');
                dialogs.push(controller);
                syncBackground();
                document.body.style.overflow = 'hidden';
                (focusableElements(element)[0] || element).focus({ preventScroll: true });
            },
            close() {
                if (!opened || dialogs.at(-1) !== controller || !canClose()) return false;
                dialogs.pop();
                opened = false;
                element.style.display = 'none';
                element.hidden = true;
                element.setAttribute('aria-hidden', 'true');
                syncBackground();
                if (typeof onClose === 'function') onClose();
                const remaining = dialogs.at(-1);
                const target = trigger?.isConnected && !trigger.closest('[hidden], [inert]') ? trigger : remaining?.element;
                if (target?.focus) target.focus({ preventScroll: true });
                return true;
            }
        };
        return controller;
    }

    document.addEventListener('keydown', event => {
        const top = dialogs.at(-1);
        if (!top) return;
        if (event.key === 'Escape') {
            event.preventDefault();
            event.stopPropagation();
            top.close();
        } else if (event.key === 'Tab') {
            const items = focusableElements(top.element);
            const first = items[0];
            const last = items.at(-1);
            if (!first) {
                event.preventDefault();
                top.element.focus();
            } else if (!top.element.contains(document.activeElement) || document.activeElement === top.element) {
                event.preventDefault();
                (event.shiftKey ? last : first).focus();
            } else if (event.shiftKey && document.activeElement === first) {
                event.preventDefault();
                last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault();
                first.focus();
            }
        }
    });

    document.addEventListener('focusin', event => {
        const top = dialogs.at(-1);
        if (top && !top.element.contains(event.target)) {
            (focusableElements(top.element)[0] || top.element).focus({ preventScroll: true });
        }
    });

    new MutationObserver(() => { if (dialogs.length) syncBackground(); })
        .observe(document.body, { childList: true });

    window.Portfolio = Object.freeze({ config, profile, profileSettings, safeUrl, projectTitles, escapeHtml, getLanguage, getPreference, setPreference, createDialog });
})();
