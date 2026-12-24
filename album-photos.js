// Match the original object URL, not the album position or a reusable row ID.
(function () {
    const base = window.Portfolio.config.supabaseUrl + '/storage/v1/object/public/media/';
    const photos = new Map();
    function add(id, filename, width, height, vi, en) {
        photos.set(base + filename, { preview: 'album/' + id + '.webp', width, height, vi, en });
    }

    add(1, '1784602995010_1.jpg', 720, 1280,
        'Hà Ngọc mặc váy màu kem, đeo vòng tay bạc trước phông nền sáng.',
        'Hà Ngọc in a cream dress and silver arm cuff against a light backdrop.');
    add(9, '1784603015487_z8055881250807_9173bc4e261a695c405506fc5c6ede55.jpg', 720, 1080,
        'Hà Ngọc đội mũ hồng, vẫy tay trước gương trang điểm.',
        'Hà Ngọc in a pink hat waving in front of a dressing room mirror.');
    add(13, '1784603018514_z8055881291465_decc9a33ab1df13b355599643757821f.jpg', 720, 1080,
        'Hà Ngọc mặc áo khoác nâu dưới ánh đèn buổi tối.',
        'Hà Ngọc in a brown jacket under evening lights.');
    add(14, '1784603019172_z8055881298108_f9655adf7085f07c082d56078a5c397f.jpg', 720, 480,
        'Hà Ngọc mặc váy hai dây màu đen trong căn phòng ánh đèn vàng.',
        'Hà Ngọc in a black strappy dress in a warmly lit room.');
    add(15, '1784603020299_z8055881333799_4e52dbdd4d12d7451692c28bdde3df5d.jpg', 720, 1280,
        'Chân dung góc nghiêng của Hà Ngọc với mái tóc dài uốn nhẹ.',
        'Three-quarter portrait of Hà Ngọc with long, softly curled hair.');
    add(16, '1784603021247_z8055881340470_4b1f0305ae880df42da1fb31650ee561.jpg', 720, 1080,
        'Hà Ngọc ngồi trước bức tường phủ ảnh thời trang.',
        'Hà Ngọc seated in front of a wall of fashion photographs.');
    add(17, '1784603022208_z8055881376514_3d60db9ccccc2957f01680f7cb2dd258.jpg', 720, 480,
        'Cận cảnh Hà Ngọc đang nói, nhìn thẳng vào ống kính.',
        'Close-up of Hà Ngọc speaking directly to the camera.');
    add(19, '1784603023490_z8055881462455_05d9a943b1082b693db67e50c8036152.jpg', 720, 983,
        'Hà Ngọc ôm bó hoa màu hồng và trắng bên cửa kính.',
        'Hà Ngọc holding a pink and white bouquet beside a glass door.');
    add(22, '1784603025934_z8055887297600_6293cc6a9a13d4a222dc2f81f60a4e69.jpg', 720, 985,
        'Hà Ngọc mặc váy đỏ thêu hoa văn, ngồi bên khóm hoa vàng.',
        'Hà Ngọc in an embroidered red dress sitting beside yellow flowers.');
    add(26, '1784603029096_z8055889371379_d7b1e60d15ec27d995f59fe7a1415da9.jpg', 720, 1082,
        'Hà Ngọc đeo khăn tốt nghiệp màu xanh trong nắng.',
        'Hà Ngọc wearing a blue graduation stole in the sunlight.');
    add(27, '1784603029703_z8055889371631_e4412901f1aa1379c05266a8591c4f5c.jpg', 720, 1080,
        'Hà Ngọc đội mũ tốt nghiệp, chống cằm sau bó hoa hồng.',
        'Hà Ngọc in a graduation cap resting her chin in her hands behind a bouquet of roses.');
    add(28, '1784603030642_z8055893482973_86e623e81ff5f4b7212ea5a679a1a1c4.jpg', 720, 482,
        'Hà Ngọc đọc sách trong căn phòng treo nhiều tranh.',
        'Hà Ngọc reading a book in a room filled with framed artwork.');
    add(29, '1784603031498_z8055902035353_4b591a0aa400ae91bc5210745d6d3020.jpg', 720, 1280,
        'Loạt ảnh hậu trường ghi lại máy quay, đoàn phim và diễn viên trên trường quay.',
        'Behind-the-scenes collage of cameras, crew and actors on set.');
    add(36, '1785834711507_VTVNGOC.jpg', 720, 960,
        'Hà Ngọc đứng trước biểu tượng VTV và dòng chữ 2026.',
        'Hà Ngọc standing in front of the VTV logo and a 2026 sign.');
    add(37, '1785836040368_SOMIHONG.jpg', 720, 1080,
        'Hà Ngọc mặc sơ mi hồng thắt nơ đen, quay nhìn lại bên phố đêm.',
        'Hà Ngọc in a pink blouse with a black bow looking back on a street at night.');
    add(38, '1785836146750_somino.jpg', 720, 1087,
        'Hà Ngọc tạo dáng với sơ mi hồng và chân váy đen bên cửa kính.',
        'Hà Ngọc posing in a pink blouse and black skirt beside a glass door.');

    window.albumPhotos = photos;

    const videos = new Map();
    function addVideo(id, filename, vi, en) {
        const path = 'album/video-' + id;
        videos.set(base + filename, { preview: path + '.mp4', poster: path + '.webp', width: 432, height: 768, vi, en });
    }
    addVideo(4, '1784602999824_8055881384902.mp4',
        'Hà Ngọc tạo dáng trong studio với áo màu kem và bốt nâu.',
        'Hà Ngọc poses in a studio in a cream top and brown boots.');
    addVideo(5, '1784603002536_8055881392484.mp4',
        'Hà Ngọc mặc áo dài đỏ và cài nơ đỏ trên tóc.',
        'Hà Ngọc wears a red áo dài and a matching hair bow.');
    addVideo(3, '1784602997938_8055881364577.mp4',
        'Hà Ngọc được tạo kiểu tóc trước buổi quay.',
        'Hà Ngọc has her hair styled before filming.');
    window.albumVideos = videos;
})();
