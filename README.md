**Portfolio Hà Ngọc**

Website HTML/CSS/JavaScript đọc nội dung từ Supabase và cho phép quản trị viên chỉnh sửa trực tiếp. Giao diện hỗ trợ tiếng Việt và tiếng Anh, chế độ sáng và tối.

**Hồ sơ 2026** dùng bản PDF tại `Nguyen-Ha-Ngoc-CV.pdf`. Cả ba nút xem CV dùng đường dẫn `Nguyen-Ha-Ngoc-CV.pdf?v=20261227` để trình duyệt tải phiên bản mới.

**Quản trị bằng một mật khẩu**

Mở `/admin`, nhập mật khẩu và bấm **Đăng nhập**. Khi xong, chọn **Thoát**. Phiên được lưu trong tab hiện tại. Trang kiểm tra quyền với Supabase trước khi mở công cụ chỉnh sửa. Không có màn hình đăng ký hoặc chọn vai trò.

**Trước lần phát hành đầu tiên có tính năng này**, làm theo [hướng dẫn thiết lập Supabase](supabase/README.md). Dùng mật khẩu mới vì mã PIN cũ từng nằm trong mã trang. Không đưa mật khẩu vào Git. Khi áp dụng SQL, trình chỉnh sửa phiên bản cũ sẽ mất quyền ghi. Hãy chuẩn bị sẵn bản build, kiểm tra bằng `npm run dev` trên máy rồi phát hành ngay sau khi xác nhận đăng nhập thành công.

**Chạy trên máy**

Cần Node.js 22.13 trở lên; khuyến nghị Node.js 24 như môi trường CI.

```sh
npm ci
npm run dev
```

Mở `http://localhost:4173` và truy cập `/admin` để chỉnh sửa. Có thể đặt biến môi trường `PORT` nếu cổng mặc định đang được dùng. Máy chủ chỉ phục vụ các tệp trong danh sách công khai. **Trang dev dùng dự án Supabase trong `portfolio-core.js`.** Thao tác lưu hoặc xóa có thể thay đổi dữ liệu thật. Dùng bộ test để kiểm tra với dữ liệu giả.

**Kiểm tra và build**

```sh
npm run verify
npm run test:browser
```

`verify` kiểm tra cú pháp JavaScript/CSS, ID HTML và đường dẫn tài sản, chạy test Node với DOM và API giả lập, kiểm tra quyền trên PostgreSQL cục bộ bằng PGlite, tạo `dist/` và đối chiếu từng tệp với danh sách phát hành.

`test:browser` tự build lại rồi kiểm tra `dist/` trên cổng 4174. Test dùng Chrome trên Windows. Trên Linux/macOS cài Chromium bằng `npx playwright install chromium` trước khi chạy. GitHub Actions chạy cả hai nhóm kiểm tra.

Các bài kiểm thử trình duyệt chặn toàn bộ request tới Supabase và trả dữ liệu giả, kể cả request ghi. Chúng không sửa portfolio đang chạy thật. Kết quả lỗi và trace nằm trong `test-results/` và được loại khỏi Git.

`npm run build` tạo lại riêng thư mục `dist/`, gồm các trang, mã ứng dụng, CV, ảnh dự phòng, favicon, ảnh chia sẻ và thư viện trình duyệt đã khóa phiên bản kèm giấy phép. Trong `source/` chỉ có `Lọc source/1.jpg` được phát hành. Muốn dùng thêm tệp cục bộ, thêm đường dẫn đã duyệt vào `siteFiles` trong `scripts/build.mjs`, chạy kiểm tra rồi mới lưu URL vào Supabase. Không sửa trực tiếp `dist/`.

**Triển khai**

Website chính thức ở [portfolio-ngoc.vercel.app](https://portfolio-ngoc.vercel.app/). Tên dự án trong Vercel là `porfolio-ngoc`. Dùng tên miền có chữ **t** trong các đường dẫn chia sẻ, canonical và Open Graph.

**Ảnh chia sẻ trên Zalo và mạng xã hội**

Trong thanh quản trị, chọn **Ảnh chia sẻ** → **Chọn ảnh**. Mẫu chân dung có sẵn tên và vai trò. Với ảnh bìa đã thiết kế, chọn **Ảnh phủ toàn khung**. Kéo thanh căn ảnh để chọn phần muốn giữ và bấm **Lưu**. Chọn **Dùng ảnh mặc định** rồi **Lưu** để trở lại mẫu ban đầu. Đóng cửa sổ khi chưa lưu sẽ hủy bản nháp trên máy. Ảnh đại diện, nội dung album và CV được quản lý riêng.

Ảnh mới là JPEG 1200 × 630 px trong tệp riêng `media/share/portfolio.jpg`. Lần lưu sau ghi đè tệp này. Trang kiểm tra phiên bản trước khi ghi, nên tránh lưu đồng thời từ hai tab. Chức năng này dùng quyền Storage của chủ trang, không cần thêm khóa vào bảng `settings`.

HTML khai báo [ảnh chia sẻ](https://portfolio-ngoc.vercel.app/share-cover.jpg) cho Open Graph và Twitter. Vercel chuyển đường dẫn đó tới `api/share-cover.mjs`. Khi tệp riêng chưa có hoặc tải lỗi, hàm trả về `og-image.jpg` đóng gói cùng website. Vercel có thể giữ ảnh 30 giây và ứng dụng nhắn tin có thể giữ bản xem trước lâu hơn. Khi chạy máy chủ tĩnh chỉ có `dist/`, cần ánh xạ `/share-cover.jpg` tới ảnh mặc định hoặc triển khai cả hàm này.

`vercel.json` cấu hình build bằng `npm run build` và xuất bản `dist/`, giữ clean URL `/admin`. Nếu dùng máy chủ tĩnh khác, cấu hình MIME cho ảnh, MP4, PDF và phông chữ WOFF2, TTF, đồng thời ánh xạ `/admin` sang `admin.html`. Trang chủ và trang chỉnh sửa tải Outfit và Font Awesome từ `vendor/` cùng tên miền. Bản build lấy phông chữ và giấy phép từ các gói đã khóa phiên bản trong `package-lock.json`.

**Các phần chính**

| File | Vai trò |
| --- | --- |
| `portfolio-core.js` | Cấu hình Supabase/bucket, kiểm tra URL, xử lý text và dialog có focus/Escape |
| `portfolio-backup.js` | Bản dự phòng công khai của liên hệ, kinh nghiệm, liên kết video, kỹ năng và thứ tự Album |
| `album-photos.js`, `album/` | Mô tả song ngữ, 16 ảnh xem trước, 3 ảnh bìa và 3 video xem trước |
| `main.js` | Tải từng phần độc lập, render nội dung, ngôn ngữ/theme, menu và xem media |
| `admin-mode.js` | Editor, lưu/xóa/sắp xếp và upload với kiểm tra lỗi |
| `index.html`, `style.css` | Cấu trúc, responsive, trạng thái tải/lỗi/rỗng và giao diện |
| `admin.html`, `admin-auth.js` | Đăng nhập bằng mật khẩu, kiểm tra phiên và đăng xuất |
| `supabase/` | Thiết lập quyền đọc, ghi và kiểm thử cơ sở dữ liệu cục bộ |
| `tests/` | Test hồi quy DOM/API và thao tác trình duyệt |
| `scripts/` | Build, kiểm tra và máy chủ local |

**Dữ liệu hiện có**

- `settings`: các dòng `key`, `value` cho `intro_vi`, `intro_en`, `hero_subtitle`, `hero_image_url`, `contact_phone`, `contact_email`, `contact_fb`, `cv_url` và hai mục kinh nghiệm `cv_eyeplus`, `cv_vfc`.
- `experience_items`: `id`, `company`, `year`, `role_vi`, `role_en`, `sort_order`.
- `skill_items` lưu `id`, `title_vi`, `title_en`, `icon_class`, `desc_vi`, `desc_en`, `sort_order`. Khi thiết lập SQL lần đầu, hệ thống thêm cột `title_vi` nếu còn thiếu.
- `album_items` lưu `id`, `type`, `url`, `file_path`, `sort_order`, `category`, `experience_id`. Với `text_link`, trường `file_path` có thể chứa JSON gồm `title`, `title_en`, `preview_image` và những thông tin bổ sung. Với ảnh hoặc video, trường này lưu đường dẫn tệp Storage.
- Upload mới dùng bucket `media` trong `portfolio-core.js`. URL preview cũ ở bucket khác vẫn đọc được nếu tệp được phép truy cập.

**Cập nhật hồ sơ**

- Ngôn ngữ ban đầu theo thứ tự ưu tiên của trình duyệt. Lựa chọn tiếng Việt hoặc tiếng Anh của khách được giữ cho lần sau.
- Truy vấn video dự án và truy vấn ảnh, video Album dùng bộ lọc riêng trên cùng bảng `album_items`. Khi truy vấn lỗi, trang giữ kết quả đã tải trong phiên. Nếu lần đầu tải thất bại, trang dùng `portfolio-backup.js` cho các mục có bản dự phòng. Dữ liệu trả về thành công, kể cả danh sách trống, luôn được ưu tiên. Cập nhật cả bản dự phòng khi thay đổi hoặc gỡ thông tin công khai.
- Trang ẩn hai video TikTok không khả dụng của Em Cúc CSKH và MENOW (kể cả bản trùng trong Freelance), cùng hai YouTube Shorts. Bộ lọc `unavailableTikToks` và `unavailableShorts` trong `main.js` dùng ID video. Các bản ghi vẫn có trong Supabase và có thể thay liên kết bằng video mới. Khi thay, cập nhật cả `portfolio-backup.js` để bản dự phòng cũng hiển thị video mới.
- Ảnh đại diện hiện tại dùng `hero-current.webp`. Album dùng bản xem trước khi URL gốc khớp với `album-photos.js`. Video trong lưới dùng ảnh bìa WebP và bản MP4 432 × 768 không có âm thanh. Người dùng bật chế độ giảm chuyển động hoặc tiết kiệm dữ liệu chỉ thấy ảnh bìa khi trình duyệt báo chế độ này. Khi bấm vào ảnh hoặc video, trang mở tệp gốc. Nếu lần đầu tải danh sách Album thất bại, trình xem dùng bản cục bộ và có thêm liên kết mở tệp gốc.
- Khi thay hoặc gỡ nội dung Album, cập nhật `portfolio-backup.js`, các mục trong `album-photos.js`, tệp trong `album/` và danh sách phát hành trong `scripts/build.mjs` rồi dựng lại trang. URL mới vẫn dùng tệp gốc cho đến khi có bản xem trước khớp URL.
- Phần Kinh nghiệm dùng chung một lưới thẻ cho công việc và dự án. Hai thẻ Eyeplus Media và VFC nằm trong `index.html`. Nếu Supabase có thẻ cùng tên, trang ưu tiên thẻ đó và các liên kết video theo ID. Với thứ tự ban đầu, SVM Media và SJC Trường Hoàng đứng trước các nhóm video. Khi sắp xếp lại các nhóm trong trình chỉnh sửa, trang dùng thứ tự đã lưu.
- Khi ID, đường dẫn và tiêu đề gốc vẫn khớp, portfolio và trang chỉnh sửa cùng hiển thị các tiêu đề song ngữ trong `portfolio-backup.js`. Khi chỉnh sửa liên kết, bạn có thể đặt tiêu đề riêng cho từng ngôn ngữ. Nếu bỏ trống tiếng Anh, cả hai ngôn ngữ dùng tiêu đề tiếng Việt.
- Thẻ SVM Media hiển thị danh sách video ngay dưới tên công ty. Lượt xem của từng video được đối chiếu trên TikTok ngày 25/12/2026 và lưu theo ID trong `svmViews` ở `main.js`. Khi cập nhật số liệu, kiểm tra lại cả 4 video và ngày hiển thị.
- Trang và trình chỉnh sửa dùng phần giới thiệu tiếng Việt, tiếng Anh và chức danh đã lưu trong `settings`. Trong lúc chờ tải hoặc khi thiếu dữ liệu, trang dùng phần giới thiệu tiếng Việt và chức danh trong `index.html`, bản tiếng Anh trong `portfolio-core.js`. Khi sửa lời giới thiệu, cập nhật cả bản mặc định tương ứng để các nút bên dưới giữ nguyên vị trí khi dữ liệu tải xong. Hàm `profileSettings` chỉ thay đường dẫn PDF cũ bằng tệp CV đóng gói.
- `projectDetails` và `skillDetails` trong `main.js` bổ sung nội dung theo CV cho các nhóm dự án và thẻ kỹ năng mặc định. Bản web không tự ghi lại dữ liệu khi tải trang. Trường năm trên thẻ dự án vẫn ẩn. Khi thiếu bản dịch, vai trò và mô tả kỹ năng hiển thị nội dung ở ngôn ngữ còn lại.

**Chỉnh sửa nội dung**

Trên thẻ **Eyeplus Media** hoặc **VFC**, bấm biểu tượng bút để sửa tên, thời gian, vai trò và liên kết. Mỗi thẻ lưu riêng trong `settings`. Chọn **Ẩn mục này trên portfolio** để ẩn khi khách xem. Trong trang quản trị, thẻ vẫn hiện để có thể bật lại. **Khôi phục nội dung ban đầu** đưa riêng thẻ đó về nội dung có sẵn trong `index.html`. Dữ liệu ẩn vẫn là dữ liệu công khai và trang có thể hiện bản mặc định khi mất kết nối. Việc sửa trên web không thay đổi tệp CV PDF.

- Khi lưu thông tin liên hệ hoặc giới thiệu, trang chỉ gửi những trường đã thay đổi. Nếu một tab khác đã sửa cùng trường, thao tác bị chặn. Đóng cửa sổ chỉnh sửa để đọc lại trước khi tiếp tục.
- Nếu phiên hết hạn khi đang sửa, bạn có thể sao chép nội dung đang nhập trước khi đóng cửa sổ và đăng nhập lại. Bản nháp này chỉ tồn tại trên màn hình hiện tại. Nút **Thoát** ở tab khác không làm mất phần đang nhập.
- Khi trùng tên công ty, trang công khai ưu tiên thẻ dự án. Trong chế độ quản trị, thẻ Eyeplus hoặc VFC bị trùng vẫn có nút sửa và thông báo lý do bị ẩn. Nếu danh sách công ty chưa tải đủ, hãy tải lại mục bị lỗi trước khi đổi tên hoặc thêm mới.
- Tên công ty, vai trò và danh sách liên kết của một mục kinh nghiệm được lưu trong một giao dịch. Xóa kinh nghiệm cũng xóa các liên kết dự án của mục đó và giữ lại ảnh, video. Việc sắp xếp mỗi danh sách thực hiện trong một giao dịch riêng.
- Nút **Lưu** bị khóa khi chưa xác định được kết quả ghi. Đóng cửa sổ để tải lại và kiểm tra dữ liệu trước khi tạo lại mục. Nếu một phần tải lại thất bại, dùng **Thử lại** tại phần đó.
- Chọn PDF để tải bản nháp lên Storage rồi bấm **Lưu** để thay cả ba liên kết CV. Trang kiểm tra kích thước, chữ ký đầu tệp và dấu kết thúc PDF. Vẫn cần mở CV để kiểm tra nội dung và bố cục. Thay tệp không xóa PDF cũ.
- Gỡ ảnh hoặc video khỏi album vẫn giữ tệp gốc trong Storage để tránh làm hỏng mục khác dùng chung tệp. Tệp vẫn có thể được mở bằng đường dẫn trực tiếp. Chỉ những bản nháp vừa tải trong phiên hiện tại mới được dọn tự động. Khi dọn thất bại, dùng **Dọn file chờ** trước khi đóng tab.
- Tải nhiều tệp xử lý từng tệp riêng. Khi mất phản hồi ghi, trang đối chiếu đường dẫn vừa tạo, dừng lô và tải lại album. Kiểm tra các tệp đã xuất hiện trước khi tiếp tục. Có thể còn tệp chưa được sử dụng trên Storage do việc tải tệp và ghi dữ liệu diễn ra riêng.

Bộ kiểm thử `tests/browser/admin-transactions.spec.js` kết nối thao tác thật trên Chrome với các hàm SQL trong PGlite. Supabase Auth, dịch vụ chuyển tiếp yêu cầu và Storage được mô phỏng. Các kiểm thử này không xác nhận cấu hình Supabase đang chạy.

Tài sản gốc trong `source/` được giữ lại. Báo cáo `AUDIT_REPORT.vi.md` lưu kết quả kiểm tra của phiên bản cũ.
