import { readFile } from 'node:fs/promises';

// Only the owner-managed object can replace the bundled cover. No caller-supplied URLs.
const objectUrl = 'https://ppzosahycxznuxeerfts.supabase.co/storage/v1/object/public/media/share/portfolio.jpg';
const maxBytes = 2 * 1024 * 1024;

// Walk JPEG segments so EXIF thumbnails cannot be mistaken for the main frame.
function isCover(bytes) {
    if (bytes.length < 4 || bytes.readUInt16BE(0) !== 0xffd8 || bytes.readUInt16BE(bytes.length - 2) !== 0xffd9) return false;
    let frame = false;
    for (let at = 2; at + 4 < bytes.length;) {
        if (bytes[at++] !== 0xff) return false;
        while (bytes[at] === 0xff) at++;
        const marker = bytes[at++];
        if (at + 2 > bytes.length) return false;
        const size = bytes.readUInt16BE(at);
        if (size < 2 || at + size >= bytes.length - 2) return false;
        if (marker === 0xc0 || marker === 0xc2) {
            if (frame || size < 11 || bytes[at + 2] !== 8 ||
                bytes.readUInt16BE(at + 3) !== 630 || bytes.readUInt16BE(at + 5) !== 1200) return false;
            frame = true;
        }
        if (marker === 0xda) return frame && size >= 8;
        at += size;
    }
    return false;
}

async function uploadedCover() {
    // Revalidate the fixed object on a CDN miss, including after an admin replacement.
    const response = await fetch(objectUrl + '?v=' + Date.now(), {
        signal: AbortSignal.timeout(1500), redirect: 'error'
    });
    if (response.status !== 200 || !/^image\/jpeg(?:;|$)/i.test(response.headers.get('content-type')) ||
        Number(response.headers.get('content-length')) > maxBytes) {
        await response.body?.cancel();
        return null;
    }
    const chunks = [];
    let total = 0;
    for await (const chunk of response.body) {
        total += chunk.length;
        if (total > maxBytes) return null;
        chunks.push(chunk);
    }
    const bytes = Buffer.concat(chunks, total);
    return isCover(bytes) ? bytes : null;
}

export default {
    async fetch(request) {
        if (request.method !== 'GET' && request.method !== 'HEAD') {
            return new Response(null, { status: 405, headers: { Allow: 'GET, HEAD' } });
        }
        const uploaded = await uploadedCover().catch(() => null);
        const image = uploaded ?? await readFile(new URL('../og-image.jpg', import.meta.url));
        return new Response(request.method === 'HEAD' ? null : image, { headers: {
            'Content-Type': 'image/jpeg',
            'Content-Length': String(image.length),
            'Cache-Control': 'public, max-age=0, s-maxage=30, must-revalidate',
            'X-Content-Type-Options': 'nosniff'
        } });
    }
};
