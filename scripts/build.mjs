import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const output = path.join(root, 'dist');
// Only list files approved for public access. Local originals and test media stay out of dist.
export const siteFiles = [
    'index.html', 'admin.html', 'style.css', 'portfolio-core.js', 'main.js', 'admin-auth.js', 'admin-mode.js',
    'favicon.svg', 'og-image.jpg', 'Nguyen-Ha-Ngoc-CV.pdf', 'source/Lọc source/1.jpg',
    'portfolio-backup.js', 'album-photos.js', 'hero-current.webp', 'share-card.mjs',
    ...[3, 4, 5].flatMap(id => ['album/video-' + id + '.webp', 'album/video-' + id + '.mp4']),
    ...[1, 9, 13, 14, 15, 16, 17, 19, 22, 26, 27, 28, 29, 36, 37, 38].map(id => 'album/' + id + '.webp')
];
// Preserve relative URLs in the published font stylesheets.
function fontFiles(folder, packageName, files) {
    return Object.fromEntries(files.map(file => [
        `vendor/${folder}/${file}`, `node_modules/${packageName}/${file}`
    ]));
}

export const publicFiles = {
    ...Object.fromEntries(siteFiles.map(file => [file, file])),
    ...fontFiles('outfit', '@fontsource-variable/outfit', [
        'index.css', 'LICENSE', 'files/outfit-latin-wght-normal.woff2', 'files/outfit-latin-ext-wght-normal.woff2'
    ]),
    ...fontFiles('be-vietnam-pro', '@fontsource/be-vietnam-pro', [
        'LICENSE',
        ...[500, 700].flatMap(weight => ['latin', 'vietnamese'].map(subset =>
            `files/be-vietnam-pro-${subset}-${weight}-normal.woff2`))
    ]),
    ...fontFiles('fontawesome', '@fortawesome/fontawesome-free', [
        'css/all.min.css', 'LICENSE.txt',
        ...['brands-400', 'regular-400', 'solid-900', 'v4compatibility'].flatMap(name => [
            `webfonts/fa-${name}.woff2`, `webfonts/fa-${name}.ttf`
        ])
    ]),
    'vendor/supabase.min.js': 'node_modules/@supabase/supabase-js/dist/umd/supabase.js',
    'vendor/Sortable.min.js': 'node_modules/sortablejs/Sortable.min.js',
    'vendor/supabase-LICENSE': 'node_modules/@supabase/supabase-js/LICENSE',
    'vendor/sortable-LICENSE': 'node_modules/sortablejs/LICENSE'
};

export async function build() {
    if (path.relative(root, output) !== 'dist') throw new Error('Build output must stay inside the project dist directory.');
    await rm(output, { recursive: true, force: true });
    await Promise.all(Object.entries(publicFiles).map(async ([file, source]) => {
        const destination = path.join(output, file);
        await mkdir(path.dirname(destination), { recursive: true });
        await copyFile(path.join(root, source), destination);
    }));
    const packageJson = JSON.parse(await readFile(path.join(root, 'package.json'), 'utf8'));
    await writeFile(path.join(output, 'vendor/versions.json'), JSON.stringify(packageJson.dependencies, null, 2) + '\n');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    await build();
    console.log('Built portfolio in dist/ with pinned local browser dependencies.');
}
