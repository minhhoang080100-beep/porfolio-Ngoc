// Only loaded by the cover editor. The public preview is a finished JPEG.
let fonts;
export function loadCoverFonts() {
    if (!fonts) {
        fonts = Promise.all([500, 700].flatMap(weight => ['latin', 'vietnamese'].map(async subset => {
            const url = '/vendor/be-vietnam-pro/files/be-vietnam-pro-' + subset + '-' + weight + '-normal.woff2';
            const face = new FontFace('Cover ' + subset, 'url(' + url + ')', { weight: String(weight) });
            document.fonts.add(await face.load());
        }))).catch(error => { fonts = null; throw error; });
    }
    return fonts;
}

// Keep the original aspect ratio. The slider moves along the cropped axis.
function fillFrame(ctx, image, x, width, position) {
    const scale = Math.max(width / image.naturalWidth, 630 / image.naturalHeight);
    const w = image.naturalWidth * scale, h = image.naturalHeight * scale;
    ctx.drawImage(image, x + (width - w) * position, (630 - h) * position, w, h);
}

export function drawCover(canvas, image, template, position) {
    const ctx = canvas.getContext('2d');
    ctx.save();
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 1200, 630);
    if (!template) {
        fillFrame(ctx, image, 0, 1200, position);
        ctx.restore();
        return;
    }

    ctx.fillStyle = '#fdf8f3';
    ctx.fillRect(0, 0, 1200, 630);
    // The blue arc echoes the highlight behind the portrait on the homepage.
    const frame = new Path2D('M 655 630 C 614 168 754 -65 1200 -40 L 1200 630 Z');
    ctx.fillStyle = '#a7d0f6';
    ctx.fill(frame);
    ctx.save();
    ctx.translate(24, 13);
    ctx.clip(frame);
    ctx.translate(-24, -13);
    ctx.fillStyle = '#fff';
    ctx.fillRect(650, 0, 550, 630);
    fillFrame(ctx, image, 650, 550, position);
    ctx.restore();

    function line(text, weight, size, spacing, ink, x, y, maxWidth) {
        ctx.font = weight + ' ' + size + 'px "Cover latin", "Cover vietnamese", sans-serif';
        ctx.letterSpacing = spacing + 'px';
        ctx.fillStyle = ink;
        ctx.fillText(text, x, y, maxWidth);
    }
    const blue = '#32628d', ink = '#202d39';
    ctx.fillStyle = blue;
    ctx.fill(new Path2D('M97 66 Q100 86 119 88 Q100 90 97 110 Q94 90 75 88 Q94 86 97 66'));
    line('PORTFOLIO', 700, 25, 6, blue, 135, 98, 310);
    line('Nguyễn', 700, 116, -5, ink, 68, 263, 528);
    line('Hà Ngọc', 700, 116, -5, ink, 68, 400, 540);
    ctx.strokeStyle = '#83bbee';
    ctx.lineWidth = 9;
    ctx.lineCap = 'round';
    ctx.stroke(new Path2D('M 79 469 C 182 446 422 447 563 462 M 375 471 Q 464 463 541 473'));
    line('Content Creator · KOC', 500, 34, -0.45, blue, 76, 525, 546);
    line('Creative Producer · VJ', 500, 34, -0.45, blue, 76, 570, 546);
    ctx.restore();
}
