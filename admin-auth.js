// The only interactive credential is the password. This fixed identifier is public.
(function () {
    'use strict';
    const loginId = 'admin@portfolio-ngoc.vercel.app';
    const form = document.getElementById('ownerLogin');
    const status = document.getElementById('loginStatus');
    const unavailable = 'Chưa kết nối được máy chủ. Vui lòng thử lại.';
    function message(text, error = true) {
        status.textContent = text;
        status.dataset.state = error ? 'error' : 'pending';
    }

    let client, storageKey;
    try {
        const config = window.Portfolio.config;
        storageKey = config.adminSessionKey;
        client = window.supabase.createClient(config.supabaseUrl, config.supabaseKey, {
            auth: { storage: sessionStorage, storageKey, detectSessionInUrl: false },
            global: {
                // A stalled save must allow reconciliation. Uploads need a longer window.
                fetch: (url, options) => {
                    const path = String(url).slice(config.supabaseUrl.length);
                    const ms = path.startsWith('/auth/v1/') ? 12000 : path.startsWith('/storage/v1/') ? 600000 : 30000;
                    const timeout = AbortSignal.timeout(ms);
                    const signal = options?.signal && AbortSignal.any ? AbortSignal.any([options.signal, timeout]) : options?.signal || timeout;
                    return fetch(url, { ...options, signal });
                }
            }
        });
    } catch (_) {
        if (form) message('Chưa tải được công cụ đăng nhập. Hãy cho phép lưu phiên và tải lại trang.');
        return;
    }

    let verified = false;
    async function signOut() {
        verified = false;
        try { await client.auth.signOut({ scope: 'local' }); }
        catch (_) { /* Clear this tab even if the server is offline. */ }
        finally { sessionStorage.removeItem(storageKey); }
    }

    async function checkOwner() {
        verified = false;
        const session = await client.auth.getSession();
        if (session.error) throw session.error;
        if (!session.data.session) return false;
        // A stored session is only a hint. Verify its bearer token and owner ID on the server.
        const { data, error, status } = await client.rpc('is_portfolio_owner').abortSignal(AbortSignal.timeout(12000));
        if (error && status !== 401 && status !== 403) throw error;
        verified = !error && data === true;
        if (!verified) await signOut();
        return verified;
    }

    window.PortfolioAuth = Object.freeze({ client, checkOwner, signOut, get isOwner() { return verified; } });
    if (!form) {
        client.auth.onAuthStateChange(event => {
            // The SDK broadcasts sign-outs across tabs even with per-tab storage.
            // Its local sign-out removes our session before notifying subscribers.
            if (event !== 'SIGNED_OUT' || !verified || sessionStorage.getItem(storageKey)) return;
            verified = false;
            if (window.dispatchEvent(new Event('portfolioSessionEnded', { cancelable: true }))) window.location.reload();
        });
        window.addEventListener('pageshow', event => {
            if (event.persisted) window.location.reload();
        });
        return;
    }

    const input = document.getElementById('loginPassword');
    const toggle = document.getElementById('togglePassword');
    const submit = document.getElementById('loginSubmit');
    toggle.addEventListener('click', () => {
        const visible = input.type === 'password';
        input.type = visible ? 'text' : 'password';
        toggle.setAttribute('aria-pressed', String(visible));
        toggle.setAttribute('aria-label', visible ? 'Ẩn mật khẩu' : 'Hiện mật khẩu');
        input.focus();
    });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (submit.disabled || !input.value) return;
        submit.disabled = input.disabled = toggle.disabled = true;
        message('Đang đăng nhập…', false);
        try {
            const { error } = await client.auth.signInWithPassword({ email: loginId, password: input.value });
            if (error) {
                if (error.status === 429) message('Bạn đã thử quá nhiều lần. Vui lòng đợi rồi thử lại.');
                else if (error.status === 400 || error.code === 'invalid_credentials') message('Mật khẩu chưa đúng. Vui lòng thử lại.');
                else message(unavailable);
            } else if (await checkOwner()) {
                input.value = '';
                window.location.replace('/');
                return;
            } else message('Phiên đăng nhập chưa có quyền chỉnh sửa.');
        } catch (_) {
            await signOut();
            message('Chưa xác nhận được quyền chỉnh sửa. Vui lòng thử lại.');
        }
        submit.disabled = input.disabled = toggle.disabled = false;
        input.focus();
        input.select();
    });
    submit.disabled = false;
})();
