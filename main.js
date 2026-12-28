// main.js

// --- Supabase Config (for dynamic data) ---
const SUPABASE_URL = window.Portfolio.config.supabaseUrl;
const SUPABASE_KEY = window.Portfolio.config.supabaseKey;

// --- i18n Translations ---
const translations = {
    vi: {
        nav_about: 'Giới thiệu', nav_experience: 'Kinh nghiệm', nav_skills: 'Kỹ năng',
        nav_album: 'Album', nav_contact: 'Liên hệ', nav_cv: 'Xem CV',
        hero_subtitle: window.Portfolio.profile.hero_subtitle,
        hero_intro: window.Portfolio.profile.intro_vi,
        hero_btn_album: 'Xem album', hero_btn_exp: 'Kinh nghiệm',
        exp_title: 'Kinh nghiệm làm việc', skills_title: 'Kỹ năng', album_title: 'Album',
        contact_title: 'Liên hệ',
        contact_desc: 'Bạn đang tìm người sản xuất video, dẫn kênh hoặc diễn xuất? Hãy gửi cho tôi ý tưởng và lịch quay dự kiến.',
        footer_tagline: 'Sáng tạo nội dung · VJ · Diễn viên tại Hà Nội'
    },
    en: {
        nav_about: 'About', nav_experience: 'Experience', nav_skills: 'Skills',
        nav_album: 'Album', nav_contact: 'Contact', nav_cv: 'View CV',
        hero_subtitle: window.Portfolio.profile.hero_subtitle,
        hero_intro: window.Portfolio.profile.intro_en,
        hero_btn_album: 'View album', hero_btn_exp: 'Experience',
        exp_title: 'Work experience', skills_title: 'Skills', album_title: 'Album',
        contact_title: 'Contact',
        contact_desc: 'Looking for a video producer, host or actress? Send me your idea and filming dates.',
        footer_tagline: 'Content creator · Video host · Actress based in Hanoi'
    }
};

Object.assign(translations.vi, {
    links_error: 'Chưa cập nhật được liên kết video. Bạn có thể thử tải lại tại đây.',
    contact_error: 'Chưa cập nhật được thông tin liên hệ. Trang đang hiển thị thông tin đã lưu.',
    work_error: 'Chưa cập nhật được kinh nghiệm. Trang đang hiển thị danh sách đã lưu.',
    saved_list: 'Chưa tải được dữ liệu mới. Trang đang hiển thị bản đã lưu.',
    loading: 'Đang tải nội dung…', section_error: 'Chưa tải được phần này. Bạn vẫn có thể xem các phần khác.',
    retry: 'Thử lại', empty: 'Nội dung đang được cập nhật.', open_image: 'Xem ảnh', open_video: 'Xem video',
    media_error: 'Không tải được nội dung. Bạn có thể mở tệp gốc.', media_unavailable: 'Nội dung không khả dụng.', open_file: 'Mở tệp gốc',
    skip_label: 'Đến nội dung chính', nav_label: 'Điều hướng chính', portrait_alt: 'Chân dung Hà Ngọc',
    menu_title: 'Điều hướng', close_menu: 'Đóng trình đơn', video_label: 'Video trong album',
    language_label: 'Chuyển sang tiếng Anh', theme_label: 'Giao diện tối', theme_title: 'Chuyển giao diện sáng hoặc tối',
    menu_label: 'Mở trình đơn', close_label: 'Đóng', project_link: 'Xem dự án', media_title: 'Xem nội dung',
    previous: 'Nội dung trước', next: 'Nội dung tiếp theo', gallery_controls: 'Điều hướng album',
    gallery_position: 'Nội dung {current} trên {total}', editor_error: 'Chưa tải được công cụ chỉnh sửa. Vui lòng thử lại.'
});
Object.assign(translations.en, {
    links_error: 'Video links could not be refreshed. You can retry here.',
    contact_error: 'Contact details could not be refreshed. Showing saved details.',
    work_error: 'Experience could not be refreshed. Showing the saved list.',
    saved_list: 'Could not load the latest content. Showing the saved version.',
    loading: 'Loading content…', section_error: 'This section could not load. Other sections are still available.',
    retry: 'Try again', empty: 'Content is being updated.', open_image: 'View image', open_video: 'Watch video',
    media_error: 'This media could not load. You can open the original file.', media_unavailable: 'This media is unavailable.', open_file: 'Open original file',
    skip_label: 'Skip to main content', nav_label: 'Main navigation', portrait_alt: 'Portrait of Hà Ngọc',
    menu_title: 'Navigation', close_menu: 'Close menu', video_label: 'Album video',
    language_label: 'Switch to Vietnamese', theme_label: 'Dark mode', theme_title: 'Switch between light and dark themes',
    menu_label: 'Open menu', close_label: 'Close', project_link: 'View project', media_title: 'Media viewer',
    previous: 'Previous media', next: 'Next media', gallery_controls: 'Album navigation',
    gallery_position: 'Item {current} of {total}', editor_error: 'Editing tools could not load. Please try again.'
});

const portfolio = window.Portfolio;
// Project links share a database table with media, but load and retry independently.
const targets = {
    settings: 'contactInfo', experience_items: 'experienceGrid', project_links: 'experienceGrid',
    skill_items: 'skillsGrid', album_items: 'albumGrid'
};
const tables = Object.keys(targets);
const cache = Object.create(null);
// Admin compares these raw values with the database, never the translated DOM.
function getPortfolioRows(table) { return cache[table]; }
const requests = Object.create(null);
const sectionStates = Object.create(null);
let mediaDialog;
let menuDialog;
let videoObserver;
const visibleVideos = new Set();
const mediaByTrigger = new WeakMap();
let galleryEntries = [];
let activeMediaIndex = -1;
let activeMediaTrigger = null;
let mediaMotionCleanup = null;
let mediaLoadCleanup = null;
let mediaSwipe = null;
let ignoreMediaBackdropClickUntil = 0;
const motionPreference = window.matchMedia ? window.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
let language = portfolio.getLanguage() === 'vi' ? 'vi' : 'en';

function makeElement(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = String(text ?? '');
    return node;
}

function currentLanguage() { return language; }
function label(key) { return translations[currentLanguage()][key] || key; }
function mediaUrl(value) { return portfolio.safeUrl(value, { allowRelative: true }); }
function renderBilingual(node) {
    // The editor reads the original attributes, including intentionally empty fields.
    const lang = currentLanguage();
    const preferred = node.dataset[lang];
    node.textContent = preferred.trim() ? preferred : node.dataset[lang === 'vi' ? 'en' : 'vi'];
}
function bilingual(node, vi, en) {
    node.dataset.vi = String(vi ?? '');
    node.dataset.en = String(en ?? '');
    renderBilingual(node);
    return node;
}
function savePreference(key, value) {
    portfolio.setPreference(key, value);
}

function applyLanguage(lang) {
    if (!translations[lang]) return;
    language = lang;
    document.documentElement.lang = lang;
    const copy = translations[lang];
    document.querySelectorAll('[data-i18n]').forEach(node => {
        const value = copy[node.dataset.i18n];
        if (value) node.textContent = value;
    });
    document.querySelectorAll('[data-vi][data-en]').forEach(renderBilingual);
    const skip = document.querySelector('.skip-link');
    if (skip) skip.textContent = copy.skip_label;
    const portrait = document.querySelector('.hero-image img');
    if (portrait) portrait.alt = copy.portrait_alt;
    const switcher = document.getElementById('lang-switch');
    if (switcher) {
        switcher.querySelector('span').textContent = lang.toUpperCase();
        switcher.setAttribute('aria-label', copy.language_label);
        switcher.title = copy.language_label;
    }
    document.getElementById('theme-switch')?.setAttribute('title', copy.theme_title);
    for (const [selector, text] of [
        ['.navbar', copy.nav_label], ['#theme-switch', copy.theme_label], ['.hamburger', copy.menu_label],
        ['.mobile-menu', copy.menu_title], ['.close-menu', copy.close_menu],
        ['#mediaModal .modal-close', copy.close_label], ['#mediaModal', copy.media_title],
        ['#modalPrev', copy.previous], ['#modalNext', copy.next], ['#modalVideo', copy.video_label]
    ]) document.querySelector(selector)?.setAttribute('aria-label', text);
    document.querySelectorAll('.album-open').forEach(labelAlbumButton);
    const pdf = document.getElementById('modalPdf');
    if (pdf) pdf.title = copy.nav_cv + ' — Hà Ngọc';
    const download = document.getElementById('modalDownload');
    if (download) download.textContent = copy.open_file;
    updateMediaNavigation();
    Object.keys(sectionStates).forEach(table => updateSectionStatus(table, sectionStates[table]));
}

function attachLinkPreview(link, value) {
    const url = mediaUrl(value);
    if (!url) return;
    let tooltip = document.querySelector('.link-preview-tooltip');
    if (!tooltip) {
        tooltip = makeElement('div', 'link-preview-tooltip');
        tooltip.setAttribute('aria-hidden', 'true');
        const image = makeElement('img');
        image.alt = '';
        tooltip.append(image);
        document.body.append(tooltip);
    }
    const position = event => {
        const rect = link.getBoundingClientRect();
        const x = typeof event.clientX === 'number' ? event.clientX : rect.left;
        const y = typeof event.clientY === 'number' ? event.clientY : rect.bottom;
        tooltip.style.left = Math.max(8, Math.min(x + 15, window.innerWidth - 258)) + 'px';
        tooltip.style.top = Math.max(8, Math.min(y + 15, window.innerHeight - 168)) + 'px';
    };
    const show = event => {
        tooltip.querySelector('img').src = url;
        position(event);
        tooltip.classList.add('active');
    };
    const hide = () => tooltip.classList.remove('active');
    link.addEventListener('mouseenter', show);
    link.addEventListener('focus', show);
    link.addEventListener('mousemove', position);
    link.addEventListener('mouseleave', hide);
    link.addEventListener('blur', hide);
    link.addEventListener('click', hide);
}

function updateSectionStatus(table, state) {
    sectionStates[table] = state;
    const target = document.getElementById(targets[table]);
    if (!target) return;
    const loading = tables.some(key => targets[key] === target.id && sectionStates[key] === 'loading');
    target.setAttribute('aria-busy', String(loading));
    let status = document.getElementById('status-' + table);
    if (!status) {
        status = makeElement('div', 'section-status');
        status.id = 'status-' + table;
        status.setAttribute('role', 'status');
        status.setAttribute('aria-live', 'polite');
        target.before(status);
    }
    status.replaceChildren();
    ['error', 'empty', 'loading'].forEach(name => status.classList.toggle(name, state === name));
    status.hidden = !state || (table === 'project_links' && state === 'loading');
    if (status.hidden) return;
    const errorKey = { project_links: 'links_error', settings: 'contact_error', experience_items: 'work_error' }[table]
        || (cache[table]?.length ? 'saved_list' : 'section_error');
    status.append(makeElement('p', '', label(state === 'error' ? errorKey : state)));
    if (state === 'error') {
        const retry = makeElement('button', 'btn btn-outline', label('retry'));
        retry.type = 'button';
        retry.addEventListener('click', () => fetchDynamicData([table]));
        status.append(retry);
    }
}

const originalPortrait = SUPABASE_URL + '/storage/v1/object/public/media/hero_1785838794559_Thi_t_k__ch_a_c__t_n.png';

function renderSettings(items) {
    const values = portfolio.profileSettings(items);
    translations.vi.hero_intro = values.intro_vi || portfolio.profile.intro_vi;
    translations.en.hero_intro = values.intro_en || portfolio.profile.intro_en;
    translations.vi.hero_subtitle = translations.en.hero_subtitle = values.hero_subtitle || portfolio.profile.hero_subtitle;
    const hero = document.querySelector('.hero-image img');
    if (hero) {
        if (!hero.dataset.fallbackSrc) hero.dataset.fallbackSrc = hero.getAttribute('src') || '';
        const custom = mediaUrl(values.hero_image_url);
        const source = custom && custom !== originalPortrait ? custom : hero.dataset.fallbackSrc;
        hero.onerror = () => {
            hero.onerror = null;
            hero.src = source === hero.dataset.fallbackSrc ? originalPortrait : hero.dataset.fallbackSrc;
        };
        if (hero.getAttribute('src') !== source) hero.src = source;
    }
    const contact = document.getElementById('contactInfo');
    if (contact) {
        ['phoneItem', 'emailItem', 'fbItem'].forEach(id => document.getElementById(id)?.remove());
        const entries = [
            ['phoneItem', values.contact_phone, values.contact_phone && 'tel:' + values.contact_phone.replace(/[^\d+]/g, ''), 'fas fa-phone-alt'],
            ['emailItem', values.contact_email, values.contact_email && 'mailto:' + values.contact_email, 'fas fa-envelope'],
            ['fbItem', 'Hà Ngọc (Facebook)', portfolio.safeUrl(values.contact_fb), 'fab fa-facebook']
        ];
        entries.forEach(([id, text, url, icon]) => {
            if (!url || !text) return;
            const link = makeElement('a', 'contact-item');
            link.id = id;
            link.href = url;
            if (id === 'fbItem') { link.target = '_blank'; link.rel = 'noopener noreferrer'; }
            const glyph = makeElement('i', icon);
            glyph.setAttribute('aria-hidden', 'true');
            link.append(glyph, makeElement('span', '', text));
            contact.append(link);
        });
    }
    const packagedCV = mediaUrl(portfolio.profile.cv_url);
    const savedCV = mediaUrl(values.cv_url);
    const cvPath = packagedCV.split('?')[0];
    const previousCVs = [cvPath, cvPath + '?v=2026', cvPath + '?v=20261225'];
    const url = !savedCV || previousCVs.includes(savedCV) ? packagedCV : savedCV;
    document.querySelectorAll('[data-cv-link]').forEach(link => {
        // A locally opened index.html can still use its trusted static PDF link.
        if (!url) { link.onclick = null; return; }
        link.href = url;
        link.rel = 'noopener noreferrer';
        link.onclick = event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            event.preventDefault();
            openMedia(url, 'pdf', link);
        };
    });
}

// Keep pristine copies for resets, independent of language changes and admin controls.
const cvCards = Array.from(document.querySelectorAll('#experienceGrid [data-cv-key]'), node => {
    const template = node.cloneNode(true);
    template.querySelectorAll('[data-en]:not([data-vi])').forEach(el => { el.dataset.vi = el.textContent; });
    return template;
});

function cvCard(template, value) {
    const card = template.cloneNode(true);
    let data;
    try { data = value && JSON.parse(value); } catch (_) { /* Use bundled content. */ }
    if (!data || typeof data.company !== 'string' || !data.company.trim()
        || typeof data.role_vi !== 'string' || !data.role_vi.trim() || !Array.isArray(data.links)) return card;
    card.dataset.cvEdited = 'true';
    card.querySelector('h3').textContent = data.company.trim();
    bilingual(card.querySelector('.role'), data.role_vi, data.role_en);
    bilingual(card.querySelector('.year'), data.year, data.year_en);
    card.querySelector('.bento-links-container')?.remove();
    const links = makeElement('div', 'bento-links-container');
    for (const project of data.links) {
        const url = portfolio.safeUrl(project?.url);
        if (!url || typeof project.title !== 'string' || !project.title.trim()) continue;
        const icon = /(^|\.)tiktok\.com$/.test(new URL(url).hostname) ? 'fab fa-tiktok' : 'fas fa-link';
        const preview = mediaUrl(project.preview_image);
        const link = projectLinkElement({ url, titles: { vi: project.title, en: project.title_en }, preview }, icon);
        if (preview) link.dataset.previewImage = project.preview_image.trim();
        links.append(link);
    }
    if (links.childElementCount) card.append(links);
    if (data.hidden === true) {
        card.dataset.cvHidden = 'true';
        card.hidden = true;
    }
    return card;
}

// Only replace the original generic titles. Keep each group's ID for its links.
const projectCaptions = new Map([
    ['Những cô em', ['Những cô em', 'VJ và sáng tạo nội dung', 'Video host & creator']],
    ['SJC Truong Hoang', ['SJC Trường Hoàng', 'Viết kịch bản, quay dựng và dẫn kênh F&B', 'Scriptwriter, video producer and host for F&B brands', '2025 – 2026']],
    ['Cô thạo U50 bán cuốn', ['Cô Thạo U50 bán cuốn', 'Sáng tạo video', 'Video creator']],
    ['Cô em cuốn Deli', ['Cô em Cuốn Deli', 'VJ và sáng tạo nội dung', 'Video host & creator']],
    ['SVM Media Company', ['SVM Media', 'Diễn viên', 'Actress', '2025']],
    ['Kim Lien Group - MG Hà Đông', ['Kim Liên Group · MG Hà Đông', 'VJ', 'Video host']],
    ['Kim Lien Group - Honda', ['Kim Liên Group · Honda', 'VJ', 'Video host']],
    ['MENOW', ['MENOW', 'VJ sản phẩm làm đẹp', 'Beauty product host']],
    ['Freelance', ['Freelance', 'VJ cho nhãn hàng và mẫu ảnh lookbook', 'Brand video host and lookbook model', '2024 – Nay']]
]);

function projectDetails(row) {
    const caption = projectCaptions.get(row.company);
    if (!caption || row.role_vi !== 'Video Creator' || row.role_en !== 'Video Creator') return row;
    const [company, role_vi, role_en, period] = caption;
    return { ...row, company, role_vi, role_en, year: period && row.year === '2024 - 2025' ? period : row.year };
}

function experienceOrder(items) {
    // Lead with SVM and SJC only while the original five groups are still in
    // their initial positions. A saved order from the editor takes precedence.
    const original = [7, 8, 9, 10, 11];
    if (!original.every((id, index) => items[index]?.id === id && items[index].sort_order === index)) return items;
    const [series, sjc, food, deli, svm, ...rest] = items;
    return [svm, sjc, series, food, deli, ...rest];
}

// Filter by video ID so duplicate links stay hidden and replacements still work.
const unavailableShorts = new Set(['p8PLdYYSVJs', 'dS_h2QjO4dg']);
const unavailableTikToks = new Set(['7628098678791687431', '7572503128306699537']);

// TikTok play counts on 2026-12-25. A replacement URL must not inherit the old video's views.
const svmViews = new Map([
    ['7592192525230804246', 246800],
    ['7591086371020852502', 1600000],
    ['7591833443890187542', 9200000],
    ['7594436987289947414', 5300000]
]);

function viewLabel(views) {
    const count = views >= 1000000 ? views / 1000000 : views;
    const vi = count.toLocaleString('vi-VN') + (views >= 1000000 ? ' triệu' : '');
    const en = count.toLocaleString('en-US') + (views >= 1000000 ? 'M' : '');
    const badge = makeElement('small', 'project-views');
    const eye = makeElement('i', 'fa-regular fa-eye');
    eye.setAttribute('aria-hidden', 'true');
    badge.append(eye, bilingual(makeElement('span'), vi, en),
        bilingual(makeElement('span', 'visually-hidden'), ' lượt xem', ' views'));
    return badge;
}

function projectLinks(items) {
    const groups = new Map(items.map(item => [String(item.id), []]));
    const entries = (cache.project_links || []).filter(row =>
        row.type === 'text_link' && groups.has(String(row.experience_id)) && portfolio.safeUrl(row.url));
    const menow = entries.find(row => row.id === 95 && row.experience_id === 14);
    for (const row of entries) {
        const url = new URL(row.url);
        const path = url.origin + url.pathname;
        if (row.id === 99 && menow && path === menow.url.split(/[?#]/)[0]) continue;
        if (['youtube.com', 'www.youtube.com'].includes(url.hostname) &&
            url.pathname.startsWith('/shorts/') && unavailableShorts.has(url.pathname.split('/')[2])) continue;
        const videoId = url.hostname === 'tiktok.com' || url.hostname.endsWith('.tiktok.com')
            ? url.pathname.match(/\/video\/(\d+)\/?$/)?.[1] : undefined;
        if (unavailableTikToks.has(videoId)) continue;
        let metadata;
        try { metadata = JSON.parse(row.file_path); } catch (_) { /* Legacy links have no metadata. */ }
        const titles = portfolio.projectTitles(row, metadata);
        groups.get(String(row.experience_id)).push({
            url: url.href, titles: titles.vi || titles.en ? titles : null, videoId, preview: metadata?.preview_image
        });
    }
    return groups;
}

function projectLinkElement(project, iconClass = 'fas fa-link') {
    const link = makeElement('a', 'bento-project-link');
    link.href = project.url;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    const title = makeElement('span');
    if (project.titles) bilingual(title, project.titles.vi, project.titles.en);
    else if (project.title) title.textContent = project.title;
    else {
        title.dataset.i18n = 'project_link';
        title.textContent = label('project_link');
    }
    const icon = makeElement('i', iconClass);
    icon.setAttribute('aria-hidden', 'true');
    link.append(icon, title);
    if (svmViews.has(project.videoId)) link.append(viewLabel(svmViews.get(project.videoId)));
    attachLinkPreview(link, project.preview);
    return link;
}

function renderExperience(items) {
    const grid = document.getElementById('experienceGrid');
    if (!grid) return;
    const fragment = document.createDocumentFragment();
    const companies = new Set(items.map(row => String(projectDetails(row).company).trim().toLowerCase()));
    const settings = portfolio.profileSettings(cache.settings);
    for (const template of cvCards) {
        const card = cvCard(template, settings[template.dataset.cvKey]);
        const company = card.querySelector('h3').textContent.trim().toLowerCase();
        if (companies.has(company)) {
            if (!window.PortfolioAuth?.isOwner) continue;
            card.dataset.cvDuplicate = 'true';
            card.hidden = true;
        }
        fragment.append(card);
    }
    const projects = projectLinks(items);
    experienceOrder(items).forEach(row => {
        const item = projectDetails(row);
        const card = makeElement('div', 'bento-card');
        card.dataset.source = 'supabase';
        card.dataset.id = String(item.id);
        const group = projects.get(String(item.id));
        const role = bilingual(makeElement('span', 'role'), item.role_vi, item.role_en);
        const summary = makeElement('p', 'project-summary');
        summary.append(role);
        const measured = new Set(group.map(project => project.videoId).filter(id => svmViews.has(id)));
        // Keep the aggregate out of the editable role, and show it only with all four distinct clips.
        if (item.company === 'SVM Media' && measured.size === svmViews.size) {
            const millions = Math.floor([...svmViews.values()].reduce((sum, count) => sum + count, 0) / 1000000);
            summary.append(bilingual(makeElement('span'),
                ` · ${millions} triệu+ lượt xem trên ${measured.size} video tiêu biểu`,
                ` · ${millions}M+ views across ${measured.size} featured videos`));
        }
        card.append(makeElement('h3', '', item.company), summary, makeElement('span', 'year', item.year));
        const links = makeElement('div', 'bento-links-container');
        group.forEach(project => links.append(projectLinkElement(project)));
        if (links.childElementCount) card.append(links);
        if (measured.size) card.append(bilingual(makeElement('small', 'project-stats-date'),
            'Lượt xem TikTok ngày 25/12/2026', 'TikTok views as of Dec 25, 2026'));
        fragment.append(card);
    });
    grid.replaceChildren(fragment);
}

// Only replace the previous stock descriptions. Each language remains editable independently.
const profileSkills = new Map([
    ['Videography', {
        title: 'Sản xuất video', en: 'Video production',
        viBefore: 'Quay phim, canh góc máy, ánh sáng chuyên nghiệp cho các nền tảng social media.',
        enBefore: 'Professional filming, camera framing, and lighting for social media platforms.',
        vi: 'Sản xuất chuỗi video cho kênh cá nhân và doanh nghiệp, quản lý booking và tiếp thị liên kết.',
        enDescription: 'I produce video series for creators and brands, manage bookings and run affiliate campaigns.'
    }],
    ['Edit & Photoshop', {
        title: 'Dựng phim và thiết kế', en: 'Editing & design',
        viBefore: 'Hậu kỳ hình ảnh, chỉnh sửa video sáng tạo, tạo hiệu ứng thị giác ấn tượng.',
        enBefore: 'Creative photo retouching and video editing, creating stunning visual effects.',
        vi: 'Dựng video ngắn, chỉnh sửa ảnh bằng Photoshop và thiết kế ấn phẩm truyền thông trên Canva.',
        enDescription: 'I edit short videos, retouch photographs in Photoshop and design social media graphics in Canva.'
    }],
    ['Scriptwriting', {
        title: 'Viết kịch bản', en: 'Scriptwriting',
        viBefore: 'Kịch bản nội dung đa chiều, dẫn dắt câu chuyện thu hút người xem.',
        enBefore: 'Multi-dimensional content scripting, leading stories that captivate audiences.',
        vi: 'Phát triển ý tưởng từ yêu cầu của nhãn hàng, viết lời thoại và biên tập kịch bản video quảng cáo.',
        enDescription: 'I turn brand briefs into concepts, dialogue and shooting scripts for commercials.'
    }],
    ['VJ & Acting', {
        title: 'Dẫn kênh và diễn xuất', en: 'Hosting & acting',
        viBefore: 'Tự tin trước ống kính, đài từ tốt, biểu cảm đa dạng phù hợp nhiều concept.',
        enBefore: 'Confident on camera, clear voice delivery, and versatile expressions across many concepts.',
        vi: 'Dẫn video cho nhãn hàng, làm mẫu ảnh lookbook và diễn xuất trong phim ngắn, phim truyền hình.',
        enDescription: 'I host branded videos, model for lookbooks and act in short films and television productions.'
    }]
]);
// The editor may have already saved the updated English title to the existing row.
for (const entry of [...profileSkills.values()]) profileSkills.set(entry.en, entry);
function skillDetails(row) {
    const copy = profileSkills.get(row.title_en);
    if (!copy) return row;
    return {
        ...row, title_vi: row.title_vi ?? copy.title, title_en: copy.en,
        desc_vi: row.desc_vi === copy.viBefore ? copy.vi : row.desc_vi,
        desc_en: row.desc_en === copy.enBefore ? copy.enDescription : row.desc_en
    };
}

function renderSkills(items) {
    const grid = document.getElementById('skillsGrid');
    if (!grid) return;
    const fragment = document.createDocumentFragment();
    items.forEach(row => {
        const item = skillDetails(row);
        const card = makeElement('div', 'skill-card');
        card.dataset.source = 'supabase';
        card.dataset.id = String(item.id);
        const iconClasses = typeof item.icon_class === 'string' && /^[a-zA-Z0-9 _-]+$/.test(item.icon_class) ? item.icon_class : 'fas fa-star';
        const icon = makeElement('i', iconClasses + ' skill-icon');
        icon.setAttribute('aria-hidden', 'true');
        card.append(icon, bilingual(makeElement('h3'), item.title_vi, item.title_en), bilingual(makeElement('p'), item.desc_vi, item.desc_en));
        fragment.append(card);
    });
    grid.replaceChildren(fragment);
}

function refreshVideoPlayback() {
    const allowed = !document.hidden && !motionPreference.matches && !navigator.connection?.saveData
        && !mediaDialog?.isOpen() && !menuDialog?.isOpen();
    document.querySelectorAll('#albumGrid video').forEach(video => {
        const visible = visibleVideos.has(video);
        // A poster is sufficient until the preview can actually play.
        if (visible && (allowed || !video.poster) && !video.getAttribute('src')) {
            video.preload = 'metadata';
            video.src = video.dataset.src;
        }
        if (allowed && visible) video.play().catch(() => {});
        else video.pause();
    });
}

function labelAlbumButton(button) {
    const action = button.dataset.mediaType === 'video' ? 'open_video' : 'open_image';
    const entry = mediaByTrigger.get(button);
    const description = entry?.alt || entry?.preview?.[currentLanguage()] || '';
    const image = button.querySelector('img');
    if (image) image.alt = description;
    const name = label(action) + ' ' + button.dataset.number;
    button.setAttribute('aria-label', button.disabled ? label('media_unavailable') : description ? name + '. ' + description : name);
}

function syncGalleryOrder() {
    // Sorting moves existing cards. Keep their media and playback state intact.
    galleryEntries = [];
    document.querySelectorAll('#albumGrid .album-open').forEach(button => {
        const entry = mediaByTrigger.get(button);
        if (entry) {
            galleryEntries.push(entry);
            button.dataset.number = String(galleryEntries.length);
        }
        labelAlbumButton(button);
    });
    activeMediaIndex = galleryEntries.findIndex(entry => entry.trigger === activeMediaTrigger);
    updateMediaNavigation();
}

function renderAlbum(items) {
    const grid = document.getElementById('albumGrid');
    if (!grid) return;
    videoObserver?.disconnect();
    visibleVideos.clear();
    grid.querySelectorAll('video').forEach(video => { video.pause(); video.removeAttribute('src'); video.load(); });
    grid.replaceChildren();
    if ('IntersectionObserver' in window) {
        videoObserver = new IntersectionObserver(entries => {
            entries.forEach(entry => {
                const video = entry.target;
                if (entry.isIntersecting) visibleVideos.add(video);
                else visibleVideos.delete(video);
            });
            refreshVideoPlayback();
        }, { threshold: 0.1 });
    }
    const fromBackup = items === window.PortfolioBackup?.album_items;
    const mediaItems = items.filter(item => item.type !== 'text_link');
    mediaItems.forEach(item => {
        const isVideo = item.type === 'video';
        const url = mediaUrl(item.url);
        const preview = (isVideo ? window.albumVideos : window.albumPhotos)?.get(url);
        const alt = typeof item.alt_text === 'string' ? item.alt_text.trim() : '';
        const card = makeElement('div', 'masonry-item skeleton');
        card.dataset.category = item.category || 'all';
        card.dataset.id = String(item.id);
        card.dataset.filePath = String(item.file_path || '');
        card.dataset.type = isVideo ? 'video' : 'image';
        const button = makeElement('button', 'album-open');
        button.type = 'button';
        button.dataset.mediaType = card.dataset.type;
        const media = makeElement(isVideo ? 'video' : 'img');
        const loaded = () => {
            card.classList.remove('skeleton');
            card.style.removeProperty('aspect-ratio');
        };
        const failed = () => {
            loaded();
            const key = url ? 'media_error' : 'media_unavailable';
            const message = makeElement('span', 'media-error', label(key));
            message.dataset.i18n = key;
            button.replaceChildren(message);
            if (isVideo) { videoObserver?.unobserve(media); visibleVideos.delete(media); media.pause(); }
        };
        media.addEventListener('error', () => {
            if (!preview) return failed();
            if (isVideo) {
                // Keep the still and the original link if the browser cannot play the preview.
                videoObserver?.unobserve(media);
                visibleVideos.delete(media);
                media.removeAttribute('src');
                media.load();
                return;
            }
            // If a preview is missing, retry once with the full-size image.
            media.addEventListener('error', failed, { once: true });
            media.src = url;
        }, { once: true });
        if (isVideo) {
            media.muted = true;
            media.loop = true;
            media.playsInline = true;
            media.preload = 'none';
            media.dataset.src = preview?.preview || url;
            media.setAttribute('aria-hidden', 'true');
            media.addEventListener('loadeddata', loaded, { once: true });
            media.addEventListener('loadedmetadata', loaded, { once: true });
            const poster = mediaUrl(item.poster_url || item.thumbnail_url) || preview?.poster;
            if (poster) media.poster = poster;
            if (preview) {
                media.style.aspectRatio = preview.width + ' / ' + preview.height;
                loaded();
            }
        } else {
            media.loading = 'lazy';
            media.decoding = 'async';
            if (preview) card.style.aspectRatio = preview.width + ' / ' + preview.height;
            media.addEventListener('load', loaded, { once: true });
        }
        button.append(media);
        card.append(button);
        grid.append(card);
        if (!url) { failed(); button.disabled = true; }
        else {
            const local = fromBackup && preview && mediaUrl(preview.preview);
            const entry = { url: local || url, original: local ? url : null, type: card.dataset.type, trigger: button, alt, preview };
            mediaByTrigger.set(button, entry);
            button.addEventListener('click', () => openMedia(entry.url, entry.type, button));
            if (isVideo && videoObserver) videoObserver.observe(media);
            else if (!isVideo) media.src = preview?.preview || url;
            else if (!media.poster) { media.preload = 'metadata'; media.src = url; }
        }
    });
    syncGalleryOrder();
    updateSectionStatus('album_items', mediaItems.length ? '' : 'empty');
    window.dispatchEvent(new Event('albumLoaded'));
}

function stopMediaMotion() {
    mediaSwipe = null;
    mediaLoadCleanup?.();
    mediaLoadCleanup = null;
    mediaMotionCleanup?.();
    mediaMotionCleanup = null;
}

function canAnimateMedia() {
    return !motionPreference.matches && !document.hidden && typeof Element.prototype.animate === 'function';
}

function thumbnailBounds(trigger) {
    const image = trigger?.querySelector('img');
    if (!trigger?.isConnected || !image?.complete || !image.naturalWidth) return null;
    const rect = trigger.getBoundingClientRect();
    // Scroll offsets round to pixels while layout bounds can be fractional.
    // Ignore rounding at the edges but never animate to an off-screen photo.
    if (rect.width <= 0 || rect.height <= 0 || Math.round(rect.top) < 0 || Math.round(rect.left) < 0
        || Math.round(rect.bottom) > window.innerHeight || Math.round(rect.right) > window.innerWidth) return null;
    return rect;
}

function morphImage(image, from, to, concealed) {
    if (!canAnimateMedia() || !from?.width || !from?.height || !to?.width || !to?.height) return;
    const ghost = makeElement('img', 'media-morph');
    ghost.alt = '';
    ghost.setAttribute('aria-hidden', 'true');
    ghost.inert = true;
    ghost.src = image.currentSrc || image.src;
    Object.assign(ghost.style, {
        left: to.left + 'px', top: to.top + 'px', width: to.width + 'px', height: to.height + 'px'
    });
    const originals = concealed.filter(Boolean).map(node => [node, node.style.opacity]);
    let animation;
    let cleaned = false;
    const cleanup = () => {
        if (cleaned) return;
        cleaned = true;
        animation?.cancel();
        ghost.remove();
        originals.forEach(([node, opacity]) => { node.style.opacity = opacity; });
        if (mediaMotionCleanup === cleanup) mediaMotionCleanup = null;
    };
    try {
        document.body.append(ghost);
        animation = ghost.animate([
            { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px) scale(${from.width / to.width}, ${from.height / to.height})` },
            { transform: 'none' }
        ], { duration: window.innerWidth <= 600 ? 300 : 420, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'both' });
        originals.forEach(([node]) => { node.style.opacity = '0'; });
        mediaMotionCleanup = cleanup;
        animation.finished.then(cleanup, cleanup);
    } catch (_) { cleanup(); } // Animation is optional; the real image remains usable.
}

function animateMediaOpen(image, trigger, origin, direction) {
    if (!canAnimateMedia()) return;
    const started = performance.now();
    const ready = () => {
        mediaLoadCleanup?.();
        mediaLoadCleanup = null;
        if (!mediaDialog?.isOpen() || !canAnimateMedia() || !image.naturalWidth || performance.now() - started > 500) return;
        if (origin && trigger?.isConnected) {
            morphImage(image, origin, image.getBoundingClientRect(), [image, trigger.querySelector('img')]);
        } else {
            let animation;
            let cleaned = false;
            const cleanup = () => {
                if (cleaned) return;
                cleaned = true;
                animation?.cancel();
                if (mediaMotionCleanup === cleanup) mediaMotionCleanup = null;
            };
            try {
                animation = image.animate([
                    { opacity: 0, transform: direction ? `translateX(${direction * 16}px)` : 'translateY(8px)' },
                    { opacity: 1, transform: 'none' }
                ], { duration: 220, easing: 'ease-out' });
                mediaMotionCleanup = cleanup;
                animation.finished.then(cleanup, cleanup);
            } catch (_) { cleanup(); }
        }
    };
    if (image.complete && image.naturalWidth) ready();
    else {
        image.addEventListener('load', ready, { once: true });
        mediaLoadCleanup = () => image.removeEventListener('load', ready);
    }
}

function animateMediaClose() {
    const interrupted = document.querySelector('.media-morph')?.getBoundingClientRect();
    stopMediaMotion();
    const image = document.getElementById('modalImg');
    const destination = thumbnailBounds(activeMediaTrigger);
    if (image?.style.display === 'block' && image.complete && image.naturalWidth && destination) {
        morphImage(image, interrupted || image.getBoundingClientRect(), destination, [activeMediaTrigger.querySelector('img')]);
    }
    return true;
}

function showPendingPhoto(image, trigger) {
    if (image.complete && image.naturalWidth) return;
    const thumbnail = trigger?.querySelector('img');
    const src = thumbnail?.currentSrc || thumbnail?.src;
    if (src && src !== image.src) {
        const preview = makeElement('img', 'modal-content');
        preview.id = 'modalPreview';
        preview.alt = image.alt;
        preview.draggable = false;
        preview.addEventListener('error', () => preview.remove(), { once: true });
        preview.src = src;
        image.before(preview);
    }
    image.hidden = true;
    const status = document.getElementById('modalStatus');
    status.dataset.i18n = 'loading';
    status.textContent = label('loading');
    status.hidden = false;
}

function clearPendingPhoto() {
    const image = document.getElementById('modalImg');
    if (!image?.hidden) return;
    image.hidden = false;
    document.getElementById('modalPreview')?.remove();
    const status = document.getElementById('modalStatus');
    status.hidden = true;
    status.dataset.i18n = 'media_error';
    status.textContent = label('media_error');
}

function clearModalMedia({ preserveMotion = false } = {}) {
    if (!preserveMotion) stopMediaMotion();
    clearPendingPhoto();
    mediaSwipe = null;
    document.querySelector('#mediaModal .modal-body')?.removeAttribute('data-media-type');
    ['modalImg', 'modalVideo', 'modalPdf'].forEach(id => {
        const node = document.getElementById(id);
        if (!node) return;
        node.style.display = 'none';
        if (id === 'modalVideo') node.pause();
        if (id === 'modalPdf' && node.hasAttribute('src')) {
            // Reset the iframe while detached. Navigating an attached frame
            // to about:blank would create another browser history entry.
            const parent = node.parentElement;
            const next = node.nextSibling;
            node.remove();
            node.removeAttribute('src');
            parent.insertBefore(node, next);
        } else node.removeAttribute('src');
        if (id === 'modalVideo') node.load();
    });
    const status = document.getElementById('modalStatus');
    if (status) status.hidden = true;
    const download = document.getElementById('modalDownload');
    if (download) { download.hidden = true; download.removeAttribute('href'); }
    // Keep navigation visible while switching items so the focused button stays focused.
    if (activeMediaIndex < 0) updateMediaNavigation();
}

function updateMediaNavigation() {
    const controls = document.getElementById('modalControls');
    if (!controls) return;
    controls.hidden = activeMediaIndex < 0;
    controls.setAttribute('aria-label', label('gallery_controls'));
    ['modalPrev', 'modalNext'].forEach(id => {
        const button = document.getElementById(id);
        if (button) button.hidden = activeMediaIndex < 0 || galleryEntries.length < 2;
    });
    const counter = document.getElementById('modalCounter');
    if (counter) {
        const current = activeMediaIndex + 1;
        const total = galleryEntries.length;
        counter.textContent = current > 0 ? `${String(current).padStart(2, '0')} / ${String(total).padStart(2, '0')}` : '';
        counter.setAttribute('aria-label', current > 0 ? label('gallery_position').replace('{current}', current).replace('{total}', total) : '');
    }
}

// The menu, CV and gallery share one history entry. Switching from the menu
// to the CV or swiping through photos must still take just one Back to close.
let dialogVisit = null;
let closingVisit = null;
function recordDialog(kind, trigger, galleryItem = null) {
    dialogVisit ??= { trigger, y: window.scrollY, url: location.href };
    dialogVisit.kind = kind;
    dialogVisit.galleryItem = galleryItem;
    const current = history.state;
    if (closingVisit || (current?.portfolioDialog === kind && current.galleryItem === galleryItem)) return;
    const state = { ...current, portfolioDialog: kind, galleryItem };
    if (kind === 'cv') state.contactCV = Boolean(trigger?.closest('#contactInfo'));
    try {
        if (current?.portfolioDialog) history.replaceState(state, '');
        else history.pushState(state, '');
    } catch (_) { /* Dialogs still work when the host restricts history changes. */ }
}

function finishDialog(kind) {
    if (dialogVisit?.kind !== kind) return;
    const visit = dialogVisit;
    dialogVisit = null;
    // The close button and Escape should consume the entry too.
    if (!closingVisit && history.state?.portfolioDialog === kind) {
        closingVisit = visit;
        history.back();
    }
}

function restoreDialogFromHistory(event) {
    // A restored gallery or CV must not cover an active edit or intercept its close.
    if (document.querySelector('.admin-modal-overlay[aria-hidden="false"]')) {
        closingVisit = null;
        return;
    }
    if (closingVisit && dialogVisit) {
        // Another dialog opened while the previous history.back() was pending.
        closingVisit = null;
        return recordDialog(dialogVisit.kind, dialogVisit.trigger, dialogVisit.galleryItem);
    }
    const origin = closingVisit || dialogVisit;
    closingVisit = null;
    const kind = event.state?.portfolioDialog;
    if (kind === 'gallery') {
        const entry = galleryEntries.find(item => item.trigger.closest('.masonry-item')?.dataset.id === event.state.galleryItem);
        if (entry) openMedia(entry.url, entry.type, entry.trigger);
        return;
    }
    if (kind === 'cv') {
        const container = event.state.contactCV ? '#contactInfo' : window.innerWidth <= 1040 ? '.mobile-menu' : '.nav-links';
        const link = document.querySelector(container + ' [data-cv-link]');
        if (link) openMedia(link.href, 'pdf', link);
        return;
    }
    if (kind === 'menu') {
        if (window.innerWidth <= 1040 && !menuDialog?.isOpen()) document.querySelector('.hamburger')?.click();
        return;
    }
    if (!origin) return;
    menuDialog?.close();
    mediaDialog?.close();
    // Browsers may restore an anchor after popstate, overriding scroll and focus.
    window.requestAnimationFrame(() => {
        if (dialogVisit || location.href !== origin.url) return;
        if (origin.destination) {
            location.assign(origin.destination);
            return;
        }
        // Cancel a pending smooth anchor scroll even if its first frame has
        // not moved yet.
        window.scrollTo({ top: origin.y, behavior: 'instant' });
        if (document.activeElement === document.body && origin.trigger?.isConnected) origin.trigger.focus({ preventScroll: true });
    });
}

function openMedia(value, type, trigger, direction = 0) {
    const url = mediaUrl(value);
    if (!url || !mediaDialog) return;
    clearModalMedia();
    const origin = !mediaDialog.isOpen() && type === 'image' ? thumbnailBounds(trigger) : null;
    activeMediaTrigger = trigger;
    const node = document.getElementById(type === 'pdf' ? 'modalPdf' : type === 'video' ? 'modalVideo' : 'modalImg');
    if (!node) return;
    document.querySelector('#mediaModal .modal-body').dataset.mediaType = type;
    node.style.display = 'block';
    node.src = url;
    const entry = mediaByTrigger.get(trigger);
    if (type === 'image') {
        node.alt = entry?.alt || entry?.preview?.[currentLanguage()] || '';
        showPendingPhoto(node, trigger);
    }
    const download = document.getElementById('modalDownload');
    if (download) {
        download.href = entry?.original || url;
        download.textContent = label('open_file');
        download.hidden = type !== 'pdf' && !entry?.original;
    }
    activeMediaIndex = galleryEntries.findIndex(entry => entry.trigger === trigger && entry.url === url && entry.type === type);
    if (type === 'pdf') recordDialog('cv', trigger);
    else if (activeMediaIndex >= 0) recordDialog('gallery', trigger, trigger.closest('.masonry-item')?.dataset.id);
    if (menuDialog?.isOpen()) menuDialog.close();
    updateMediaNavigation();
    const source = trigger?.closest('[hidden], [inert]') ? document.querySelector('.hamburger') : trigger;
    mediaDialog.open(source);
    refreshVideoPlayback();
    if (type === 'image') animateMediaOpen(node, trigger, origin, direction);
    if (type === 'video') node.play().catch(() => {});
}

function navigateMedia(direction) {
    if (activeMediaIndex < 0 || galleryEntries.length < 2 || !mediaDialog?.isOpen()) return;
    const entry = galleryEntries[(activeMediaIndex + direction + galleryEntries.length) % galleryEntries.length];
    openMedia(entry.url, entry.type, entry.trigger, direction);
}

function installMediaSwipe(stage) {
    if (!stage) return;
    // Leave video controls and native pinch/vertical gestures to the browser.
    stage.closest('.modal')?.addEventListener('pointerdown', event => {
        if (event.pointerType === 'touch' && !event.isPrimary) mediaSwipe = null;
    }, { passive: true, capture: true });
    stage.addEventListener('pointerdown', event => {
        mediaSwipe = null;
        if (event.pointerType !== 'touch' || !event.isPrimary || !mediaDialog?.isOpen() || activeMediaIndex < 0 || galleryEntries.length < 2) return;
        if (event.target.closest('video,audio,iframe,button,a,input,textarea,select') || (window.visualViewport?.scale || 1) > 1.05) return;
        mediaSwipe = { id: event.pointerId, x: event.clientX, y: event.clientY, started: performance.now() };
    }, { passive: true });
    stage.addEventListener('pointerup', event => {
        const gesture = mediaSwipe;
        mediaSwipe = null;
        if (!gesture || event.pointerId !== gesture.id || !event.isPrimary || (window.visualViewport?.scale || 1) > 1.05) return;
        const dx = event.clientX - gesture.x;
        const dy = event.clientY - gesture.y;
        if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.5 || performance.now() - gesture.started > 900) return;
        ignoreMediaBackdropClickUntil = performance.now() + 400;
        navigateMedia(dx < 0 ? 1 : -1);
    }, { passive: true });
    ['pointercancel', 'lostpointercapture'].forEach(name => stage.addEventListener(name, () => { mediaSwipe = null; }, { passive: true }));
}

async function loadAdminTools() {
    let status = document.getElementById('adminToolsStatus');
    if (!status) {
        status = makeElement('div', 'section-status');
        status.id = 'adminToolsStatus';
        status.setAttribute('role', 'status');
        document.querySelector('.hero-content')?.prepend(status);
    }
    status.replaceChildren(makeElement('p', '', label('loading')));
    const loadScript = src => new Promise((resolve, reject) => {
        const script = document.createElement('script');
        script.src = src;
        script.onload = resolve;
        script.onerror = () => { script.remove(); reject(new Error('Script failed')); };
        document.head.append(script);
    });
    try {
        if (!window.supabase) await loadScript('vendor/supabase.min.js');
        if (!window.PortfolioAuth) await loadScript('admin-auth.js');
        if (!await window.PortfolioAuth.checkOwner()) {
            status.remove();
            return;
        }
        if (!window.Sortable) await loadScript('vendor/Sortable.min.js');
        // The first public render may already have omitted a duplicate. Keep it
        // editable for the owner without changing which card visitors see.
        if (cache.experience_items && document.querySelectorAll('#experienceGrid [data-cv-key]').length < cvCards.length) {
            renderExperience(cache.experience_items);
            applyLanguage(currentLanguage());
        }
        await loadScript('admin-mode.js');
        if (!document.body.classList.contains('admin-mode')) throw new Error('Editor unavailable');
        status.remove();
    } catch (_) {
        const message = makeElement('p', '', label('editor_error'));
        message.dataset.i18n = 'editor_error';
        const retry = makeElement('button', 'btn btn-outline', label('retry'));
        retry.type = 'button';
        retry.dataset.i18n = 'retry';
        retry.addEventListener('click', loadAdminTools, { once: true });
        const exit = makeElement('button', 'btn btn-outline', currentLanguage() === 'en' ? 'Sign out' : 'Thoát');
        exit.type = 'button';
        exit.addEventListener('click', async () => {
            if (window.PortfolioAuth) await window.PortfolioAuth.signOut();
            else sessionStorage.removeItem(portfolio.config.adminSessionKey);
            window.location.reload();
        }, { once: true });
        status.replaceChildren(message, retry, exit);
    }
}

function applySection(table, data) {
    cache[table] = data;
    if (table === 'settings') renderSettings(data);
    if (table === 'skill_items') renderSkills(data);
    if (table === 'album_items') renderAlbum(data);
    if (table === 'settings' || table === 'experience_items' || (table === 'project_links' && cache.experience_items)) {
        renderExperience(cache.experience_items || []);
    }
}

async function fetchTable(table) {
    const previous = requests[table];
    if (previous) previous.controller.abort();
    const request = { controller: new AbortController() };
    requests[table] = request;
    updateSectionStatus(table, 'loading');
    let timeout;
    try {
        const operation = (async () => {
            const resource = table === 'project_links' ? 'album_items' : table;
            const query = new URLSearchParams({ select: '*' });
            if (table !== 'settings') query.set('order', 'sort_order,id');
            if (table === 'project_links') query.set('type', 'eq.text_link');
            if (table === 'album_items') query.set('or', '(type.neq.text_link,type.is.null)');
            const response = await fetch(SUPABASE_URL + '/rest/v1/' + resource + '?' + query, {
                headers: { apikey: SUPABASE_KEY },
                signal: request.controller.signal
            });
            if (!response.ok) throw new Error('HTTP ' + response.status);
            const data = await response.json();
            if (!Array.isArray(data) || data.some(item => !item || typeof item !== 'object')) throw new Error('Invalid data');
            return data;
        })();
        const deadline = new Promise((_, reject) => {
            timeout = setTimeout(() => { request.controller.abort(); reject(new Error('Request timed out')); }, 12000);
            request.controller.signal.addEventListener('abort', () => reject(new Error('Request aborted')), { once: true });
        });
        const data = await Promise.race([operation, deadline]);
        if (requests[table] !== request) return 'superseded';
        applySection(table, data);
        if (table !== 'album_items') {
            const hasContent = data.length || table === 'project_links' || (table === 'experience_items' && cvCards.length);
            updateSectionStatus(table, hasContent ? '' : 'empty');
        }
        applyLanguage(currentLanguage());
        return 'loaded';
    } catch (error) {
        if (requests[table] !== request) return 'superseded';
        const backup = window.PortfolioBackup?.[table];
        if (!cache[table] && backup) {
            applySection(table, backup);
            applyLanguage(currentLanguage());
        }
        updateSectionStatus(table, 'error');
        console.warn('Unable to load portfolio section:', table);
        return 'failed';
    } finally {
        clearTimeout(timeout);
        if (requests[table] === request) delete requests[table];
    }
}

async function fetchDynamicData(selectedTables = tables) {
    const requested = Array.isArray(selectedTables) ? tables.filter(table => selectedTables.includes(table)) : tables;
    const results = await Promise.allSettled(requested.map(fetchTable));
    // A newer request owns its table's state, including the decision to re-enable editing.
    const selected = requested.filter((_, index) => results[index].value !== 'superseded');
    const failed = selected.filter(table => sectionStates[table] === 'error' || sectionStates[table] === 'loading'
        || results[requested.indexOf(table)].status === 'rejected');
    const detail = { selected, failed };
    window.dispatchEvent(new CustomEvent('dynamicDataLoaded', { detail }));
    return detail;
}

// A smooth anchor jump can end at the old coordinates if content loads mid-scroll.
// Only follow the requested section during initial loading and until the next input.
function followInitialSection(loading) {
    const listeners = new AbortController();
    const options = { signal: listeners.signal, passive: true };
    let hash = location.hash;
    const cancel = () => { hash = ''; };
    for (const event of ['wheel', 'touchstart', 'pointerdown', 'keydown']) {
        window.addEventListener(event, cancel, options);
    }
    document.addEventListener('click', event => {
        const link = event.target.closest('a[href^="#"]');
        if (link && !event.defaultPrevented && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
            hash = link.hash;
        }
    }, { ...options, capture: true });
    const align = () => {
        if (!hash || hash !== location.hash || mediaDialog?.isOpen()) return;
        const section = document.getElementById(hash.slice(1));
        if (section?.matches('main > section')) section.scrollIntoView({ behavior: 'instant', block: 'start' });
    };
    const observer = window.ResizeObserver && new ResizeObserver(align);
    observer?.observe(document.querySelector('main'));
    loading.finally(() => {
        observer?.disconnect();
        // Let the browser apply the last pending smooth-scroll frame first.
        window.requestAnimationFrame(() => {
            listeners.abort();
            align();
        });
    });
}

function initializePortfolio() {
    // Keep the Vietnamese résumé readable in the HTML, even before scripts load.
    document.querySelectorAll('main [data-en]:not([data-vi])').forEach(node => {
        node.dataset.vi = node.textContent.trim();
    });
    window.addEventListener('albumOrderChanged', syncGalleryOrder);
    const modal = document.getElementById('mediaModal');
    if (modal) {
        mediaDialog = portfolio.createDialog(modal, {
            display: 'grid', canClose: animateMediaClose,
            onClose: () => {
                finishDialog(activeMediaIndex >= 0 ? 'gallery' : 'cv');
                activeMediaIndex = -1;
                activeMediaTrigger = null;
                clearModalMedia({ preserveMotion: true });
                refreshVideoPlayback();
            }
        });
        window.addEventListener('popstate', restoreDialogFromHistory);
        modal.querySelector('.modal-close')?.addEventListener('click', () => mediaDialog.close());
        modal.addEventListener('click', event => {
            if (event.target.classList.contains('modal-body') && performance.now() < ignoreMediaBackdropClickUntil) return;
            if (event.target === modal || event.target.classList.contains('modal-body')) mediaDialog.close();
        });
        const body = modal.querySelector('.modal-body');
        const status = makeElement('p', 'media-error', label('media_error'));
        status.id = 'modalStatus';
        status.dataset.i18n = 'media_error';
        status.hidden = true;
        status.setAttribute('role', 'status');
        body?.append(status);
        const controls = makeElement('div', 'modal-controls');
        controls.id = 'modalControls';
        controls.hidden = true;
        controls.setAttribute('role', 'group');
        const counter = makeElement('span', 'modal-counter');
        counter.id = 'modalCounter';
        counter.setAttribute('role', 'status');
        counter.setAttribute('aria-live', 'polite');
        counter.setAttribute('aria-atomic', 'true');
        [['modalPrev', 'modal-nav modal-prev', -1], ['modalNext', 'modal-nav modal-next', 1]].forEach(([id, className, direction]) => {
            const button = makeElement('button', className);
            button.id = id;
            button.type = 'button';
            button.hidden = true;
            const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
            svg.setAttribute('viewBox', '0 0 24 24');
            svg.setAttribute('fill', 'none');
            svg.setAttribute('stroke', 'currentColor');
            svg.setAttribute('stroke-width', '1.6');
            svg.setAttribute('stroke-linecap', 'round');
            svg.setAttribute('stroke-linejoin', 'round');
            svg.setAttribute('aria-hidden', 'true');
            svg.setAttribute('focusable', 'false');
            const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
            path.setAttribute('d', direction < 0 ? 'M14 6l-6 6 6 6' : 'M10 6l6 6-6 6');
            svg.append(path);
            button.append(svg);
            button.addEventListener('click', () => navigateMedia(direction));
            controls.append(button);
            if (direction < 0) controls.append(counter);
        });
        modal.append(controls);
        const modalImage = document.getElementById('modalImg');
        if (modalImage) {
            modalImage.draggable = false;
            // Reveal the original before the animation measures its bounds.
            modalImage.addEventListener('load', clearPendingPhoto);
        }
        installMediaSwipe(body);
        document.addEventListener('keydown', event => {
            if (!mediaDialog.isOpen() || event.target.matches?.('video,audio,iframe,input,textarea,select') || event.altKey || event.ctrlKey || event.metaKey) return;
            if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault();
                navigateMedia(event.key === 'ArrowLeft' ? -1 : 1);
            }
        });
        ['modalImg', 'modalVideo', 'modalPdf'].forEach(id => document.getElementById(id)?.addEventListener('error', event => {
            if (!event.currentTarget.getAttribute('src')) return;
            stopMediaMotion();
            clearPendingPhoto();
            event.currentTarget.style.display = 'none';
            status.hidden = false;
            const download = document.getElementById('modalDownload');
            if (download?.hasAttribute('href')) download.hidden = false;
        }));
    }
    const menu = document.querySelector('.mobile-menu');
    const toggle = document.querySelector('.hamburger');
    if (menu && toggle) {
        menuDialog = portfolio.createDialog(menu, { display: 'flex', onClose: () => {
            finishDialog('menu');
            menu.classList.remove('active'); menu.hidden = true; menu.inert = true; toggle.setAttribute('aria-expanded', 'false'); refreshVideoPlayback();
        } });
        toggle.addEventListener('click', () => {
            if (menuDialog.isOpen()) { menuDialog.close(); return; }
            recordDialog('menu', toggle);
            menu.hidden = false; menu.inert = false; menu.classList.add('active');
            toggle.setAttribute('aria-expanded', 'true'); menuDialog.open(toggle);
            refreshVideoPlayback();
        });
        menu.querySelector('.close-menu')?.addEventListener('click', () => menuDialog.close());
        menu.querySelectorAll('.mobile-link[href^="#"]').forEach(link => link.addEventListener('click', event => {
            if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            if (history.state?.portfolioDialog === 'menu' && dialogVisit) {
                // Navigate only after Back consumes the menu, so it cannot reopen
                // when returning from the destination.
                event.preventDefault();
                dialogVisit.destination = link.hash;
            }
            menuDialog.close();
        }));
        window.addEventListener('resize', () => { if (window.innerWidth > 1040) menuDialog.close(); });
    }
    const themeSwitch = document.getElementById('theme-switch');
    let dark = false;
    try { dark = localStorage.getItem('portfolioTheme') === 'dark'; } catch (_) { /* Use default theme. */ }
    const setTheme = () => {
        document.body.toggleAttribute('data-theme', dark);
        if (dark) document.body.setAttribute('data-theme', 'dark');
        themeSwitch?.setAttribute('aria-pressed', String(dark));
    };
    setTheme();
    themeSwitch?.addEventListener('click', () => { dark = !dark; setTheme(); savePreference('portfolioTheme', dark ? 'dark' : 'light'); });
    document.getElementById('lang-switch')?.addEventListener('click', () => {
        const lang = document.documentElement.lang === 'en' ? 'vi' : 'en';
        savePreference('portfolioLang', lang);
        applyLanguage(lang);
    });
    applyLanguage(currentLanguage());
    const navbar = document.querySelector('.navbar');
    let scrollPending = false;
    window.addEventListener('scroll', () => {
        if (scrollPending) return;
        scrollPending = true;
        window.requestAnimationFrame(() => { navbar?.classList.toggle('scrolled', window.scrollY > 50); scrollPending = false; });
    }, { passive: true });
    const cursor = document.getElementById('custom-cursor');
    const pointer = window.matchMedia ? window.matchMedia('(min-width: 769px) and (pointer: fine)') : { matches: false };
    if (cursor) {
        document.addEventListener('mousemove', event => {
            if (!pointer.matches || motionPreference.matches) return;
            document.body.classList.add('custom-cursor-enabled');
            cursor.style.transform = `translate3d(${event.clientX}px, ${event.clientY}px, 0) translate(-50%, -50%)`;
            cursor.classList.toggle('hover', Boolean(event.target.closest('a,button,input,textarea')));
        });
        document.documentElement.addEventListener('mouseleave', () => document.body.classList.remove('custom-cursor-enabled'));
        const resetCursor = () => document.body.classList.remove('custom-cursor-enabled');
        pointer.addEventListener?.('change', resetCursor);
        motionPreference.addEventListener?.('change', resetCursor);
    }
    document.addEventListener('visibilitychange', () => {
        if (document.hidden) { stopMediaMotion(); document.getElementById('modalVideo')?.pause(); }
        refreshVideoPlayback();
    });
    motionPreference.addEventListener?.('change', refreshVideoPlayback);
    motionPreference.addEventListener?.('change', stopMediaMotion);
    window.addEventListener('resize', stopMediaMotion);
    window.addEventListener('pagehide', stopMediaMotion);
    // Keep readable static content visible while independent data requests finish.
    document.querySelectorAll('.reveal').forEach(node => node.classList.add('active'));
    const title = document.getElementById('typewriter');
    if (title && !title.textContent.trim()) title.textContent = 'HÀ NGỌC';
    renderSettings([]);
    followInitialSection(fetchDynamicData());
    try {
        if (sessionStorage.getItem(portfolio.config.adminSessionKey)) loadAdminTools();
    } catch (_) { /* Public view also works with browser storage disabled. */ }
}

if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initializePortfolio, { once: true });
else initializePortfolio();
