**Portfolio Hà Ngọc**

Website HTML/CSS/JavaScript đọc nội dung từ Supabase và cho phép quản trị viên chỉnh sửa trực tiếp. Giao diện hỗ trợ tiếng Việt và tiếng Anh, chế độ sáng và tối.

**Hồ sơ 2026** dùng bản PDF tại `Nguyen-Ha-Ngoc-CV.pdf`. Cả ba nút xem CV dùng đường dẫn `Nguyen-Ha-Ngoc-CV.pdf?v=20261225` để trình duyệt tải phiên bản mới. Bản này giữ trang `/admin` với PIN cũ và không cần cài đặt Auth, tạo bảng hay chạy SQL. PIN chỉ điều khiển giao diện chỉnh sửa trong trình duyệt.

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

`verify` kiểm tra cú pháp JavaScript/CSS, ID HTML và đường dẫn tài sản, chạy test Node với DOM và API giả lập, tạo `dist/` và đối chiếu từng tệp với danh sách phát hành.

`test:browser` tự build lại rồi kiểm tra `dist/` trên cổng 4174. Test dùng Chrome trên Windows. Trên Linux/macOS cài Chromium bằng `npx playwright install chromium` trước khi chạy. GitHub Actions chạy cả hai nhóm kiểm tra.

Các bài kiểm thử trình duyệt chặn toàn bộ request tới Supabase và trả dữ liệu giả, kể cả request ghi. Chúng không sửa portfolio đang chạy thật. Kết quả lỗi và trace nằm trong `test-results/` và được loại khỏi Git.

`npm run build` tạo lại riêng thư mục `dist/`, gồm các trang, mã ứng dụng, CV, ảnh dự phòng, favicon, ảnh chia sẻ và thư viện trình duyệt đã khóa phiên bản kèm giấy phép. Trong `source/` chỉ có `Lọc source/1.jpg` được phát hành. Muốn dùng thêm tệp cục bộ, thêm đường dẫn đã duyệt vào `siteFiles` trong `scripts/build.mjs`, chạy kiểm tra rồi mới lưu URL vào Supabase. Không sửa trực tiếp `dist/`.

**Triển khai**

Website chính thức ở [portfolio-ngoc.vercel.app](https://portfolio-ngoc.vercel.app/). Tên dự án trong Vercel là `porfolio-ngoc`. Dùng tên miền có chữ **t** trong các đường dẫn chia sẻ, canonical và Open Graph.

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
| `admin.html` | Trang nhập PIN hiện có |
| `tests/` | Test hồi quy DOM/API và thao tác trình duyệt |
| `scripts/` | Build, kiểm tra và máy chủ local |

**Dữ liệu hiện có**

- `settings`: các dòng `key`, `value` cho `intro_vi`, `intro_en`, `hero_subtitle`, `hero_image_url`, `contact_phone`, `contact_email`, `contact_fb`, `cv_url`.
- `experience_items`: `id`, `company`, `year`, `role_vi`, `role_en`, `sort_order`.
- `skill_items`: `id`, `title_en`, `icon_class`, `desc_vi`, `desc_en`, `sort_order`.
- `album_items`: `id`, `type`, `url`, `file_path`, `sort_order`, `category`, `experience_id`. Với `text_link`, `file_path` chứa JSON `{ "title": "...", "preview_image": "..." }`; với ảnh/video, trường này lưu đường dẫn object Storage.
- Upload mới dùng bucket `media` trong `portfolio-core.js`. URL preview cũ ở bucket khác vẫn đọc được nếu tệp được phép truy cập.

**Cập nhật hồ sơ**

- Ngôn ngữ ban đầu theo thứ tự ưu tiên của trình duyệt. Lựa chọn tiếng Việt hoặc tiếng Anh của khách được giữ cho lần sau.
- Truy vấn video dự án và truy vấn ảnh, video Album dùng bộ lọc riêng trên cùng bảng `album_items`. Khi truy vấn lỗi, trang giữ kết quả đã tải trong phiên. Nếu lần đầu tải thất bại, trang dùng `portfolio-backup.js` cho các mục có bản dự phòng. Dữ liệu trả về thành công, kể cả danh sách trống, luôn được ưu tiên. Cập nhật cả bản dự phòng khi thay đổi hoặc gỡ thông tin công khai.
- Trang ẩn hai video TikTok không khả dụng của Em Cúc CSKH và MENOW (kể cả bản trùng trong Freelance), cùng hai YouTube Shorts. Bộ lọc `unavailableTikToks` và `unavailableShorts` trong `main.js` dùng ID video. Các bản ghi vẫn có trong Supabase và có thể thay liên kết bằng video mới. Khi thay, cập nhật cả `portfolio-backup.js` để bản dự phòng cũng hiển thị video mới.
- Ảnh đại diện hiện tại dùng `hero-current.webp`. Album dùng bản xem trước khi URL gốc khớp với `album-photos.js`. Video trong lưới dùng ảnh bìa WebP và bản MP4 432 × 768 không có âm thanh. Người dùng bật chế độ giảm chuyển động hoặc tiết kiệm dữ liệu chỉ thấy ảnh bìa khi trình duyệt báo chế độ này. Khi bấm vào ảnh hoặc video, trang mở tệp gốc. Nếu lần đầu tải danh sách Album thất bại, trình xem dùng bản cục bộ và có thêm liên kết mở tệp gốc.
- Khi thay hoặc gỡ nội dung Album, cập nhật `portfolio-backup.js`, các mục trong `album-photos.js`, tệp trong `album/` và danh sách phát hành trong `scripts/build.mjs` rồi dựng lại trang. URL mới vẫn dùng tệp gốc cho đến khi có bản xem trước khớp URL.
- Phần Kinh nghiệm dùng chung một lưới thẻ cho công việc và dự án. Hai thẻ EyesPlus Media và VFC nằm trong `index.html`. Nếu Supabase có thẻ cùng tên, trang ưu tiên thẻ đó và các liên kết video theo ID. Với thứ tự ban đầu, SVM Media và SJC Trường Hoàng đứng trước các nhóm video. Khi sắp xếp lại các nhóm trong trình chỉnh sửa, trang dùng thứ tự đã lưu.
- Tiêu đề tiếng Việt và tiếng Anh của 27 video nằm trong `project_links` ở `portfolio-backup.js`. Trang dùng cặp tiêu đề này khi ID, đường dẫn video (bỏ qua tham số chia sẻ) và tên gốc còn khớp. Khi đổi tên hoặc thay video trong trình chỉnh sửa, tên bạn lưu sẽ hiển thị ở cả hai ngôn ngữ. Để thêm bản dịch, cập nhật tên gốc, đường dẫn và hai tiêu đề tương ứng trong bản dự phòng.
- Số lượt xem của 4 video SVM Media được đối chiếu trên TikTok ngày 25/12/2026. Trang lấy số liệu từ `svmViews` trong `main.js` theo ID video và chỉ hiện tổng khi có đủ 4 video khác nhau. Khi cập nhật, kiểm tra lại cả 4 video và thay số liệu, ngày hiển thị, CV và phiên bản đường dẫn PDF.
- Trang và trình chỉnh sửa dùng phần giới thiệu tiếng Việt, tiếng Anh và chức danh đã lưu trong `settings`. Trong lúc chờ tải hoặc khi thiếu dữ liệu, trang dùng phần giới thiệu tiếng Việt và chức danh trong `index.html`, bản tiếng Anh trong `portfolio-core.js`. Khi sửa lời giới thiệu, cập nhật cả bản mặc định tương ứng để các nút bên dưới giữ nguyên vị trí khi dữ liệu tải xong. Hàm `profileSettings` chỉ thay đường dẫn PDF cũ bằng tệp CV đóng gói.
- `projectDetails` và `skillDetails` trong `main.js` bổ sung nội dung theo CV cho các nhóm dự án và thẻ kỹ năng mặc định. Bản web không tự ghi lại dữ liệu khi tải trang. Trường năm trên thẻ dự án vẫn ẩn. Khi thiếu bản dịch, vai trò và mô tả kỹ năng hiển thị nội dung ở ngôn ngữ còn lại.

**Chỉnh sửa nội dung**

Editor giữ ID khi sửa link dự án. Sau khi lưu, các thẻ bị khóa đến khi đọc lại dữ liệu. Nếu một mục chưa tải lại được, bấm **Thử lại** ở mục đó trước khi sửa tiếp. Nếu mất phản hồi khi tạo bản ghi, tải lại trang để đối chiếu trước khi tạo lại. Khi đổi thứ tự album thành công, trình xem ảnh cập nhật thứ tự ngay.

Xóa một nhóm dự án sẽ giữ ảnh/video trong album. Nếu mất phản hồi, trang cố gắng đối chiếu lại bản ghi và khôi phục liên kết khi có thể. Lưu hoặc xóa nhiều bản ghi vẫn gồm nhiều yêu cầu riêng, nên khi có lỗi cần kiểm tra kết quả trước khi tiếp tục.

Việc thay đổi DB và dọn file Storage là các bước riêng; lỗi dọn file cần được báo rõ và xử lý lại. Các test mô phỏng lỗi từng bước để tránh xóa file khi bản ghi chưa được xóa thành công. Không có transaction chung giữa DB và Storage trong ứng dụng này.

Tài sản gốc trong `source/` được giữ lại. Báo cáo `AUDIT_REPORT.vi.md` lưu kết quả kiểm tra của phiên bản cũ.
