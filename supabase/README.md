# Quản trị bằng một mật khẩu

Chủ portfolio chỉ nhập mật khẩu trên trang quản trị. Thiết lập [đăng nhập bằng mật khẩu](https://supabase.com/docs/reference/javascript/auth-signinwithpassword) và [quyền truy cập dữ liệu](https://supabase.com/docs/guides/database/postgres/row-level-security) một lần trong Supabase trước khi đưa phiên bản này lên web.

1. Kiểm tra đúng dự án có các bảng `settings`, `experience_items`, `skill_items`, `album_items`, bucket công khai `media` và [RLS của Storage](https://supabase.com/docs/guides/storage/security/access-control) đang bật. Bật đăng nhập Email. Nếu dự án chỉ dành cho portfolio, tắt đăng ký công khai.
2. Trong **Authentication → Users → Add user → Create new user**, tự tạo `admin@portfolio-ngoc.vercel.app`, đặt mật khẩu mạnh, riêng biệt và chọn **Auto Confirm User**. Đây là định danh nội bộ, không có hộp thư nhận lời mời hay liên kết khôi phục. Lưu mật khẩu trong trình quản lý mật khẩu.
3. **Chỉ tiếp tục nếu chính bạn vừa tạo tài khoản này.** Nếu thấy định danh có sẵn mà chưa xác minh nguồn gốc, dừng lại. Trong **SQL Editor**, dùng vai trò `postgres` chạy toàn bộ [tệp SQL](migrations/20261228000000_portfolio_owner.sql) một lần. Không cần điền UUID hoặc mật khẩu vào SQL.
4. Kiểm tra trang công khai trong cửa sổ riêng tư, đăng nhập trang quản trị bằng mật khẩu, rồi đăng xuất và tải lại để xác nhận đã thoát quyền sửa.

SQL kiểm tra các cột cần thiết, kiểu ID, khóa duy nhất của `settings.key` và cấu hình Storage trước khi đổi quyền. Nếu các điều kiện này không đạt hoặc không tìm được đúng một tài khoản hợp lệ, giao dịch sẽ bị hủy. Quyền sửa gắn với ID ban đầu. Tạo lại cùng địa chỉ không khôi phục quyền. Không xóa tài khoản khi cần đổi mật khẩu.

SQL giữ nguyên nội dung và các policy cũ. Chỉ 10 khóa trong `portfolio_setting_keys` được đọc và sửa qua web. Nếu một thao tác hợp lệ bị chặn, kiểm tra các [policy hạn chế](https://www.postgresql.org/docs/current/sql-createpolicy.html) hiện có. Không mở quyền ghi công khai.

## Khi lưu nội dung

Tệp SQL thêm cột `skill_items.title_vi` nếu còn thiếu để lưu riêng tiêu đề tiếng Việt. Các dòng cũ tiếp tục dùng bản dịch mặc định. Cột `settings.key` cần có ràng buộc duy nhất. Nếu có cột `settings.updated_at`, máy chủ cập nhật thời gian khi giá trị thay đổi.

Ba hàm `save_portfolio_settings`, `save_portfolio_experience` và `reorder_portfolio_items` kiểm tra dữ liệu ban đầu trước khi ghi. Mỗi lần gọi thành công sẽ lưu trọn bộ thay đổi trong một giao dịch. Nếu gặp mã `PT409`, hãy tải lại dữ liệu và kiểm tra nội dung mới trước khi sửa tiếp. Xóa kinh nghiệm sẽ xóa các link dự án gắn với mục đó và giữ ảnh, video trong album. Việc tải file lên Storage diễn ra riêng.

Khi xóa kinh nghiệm, máy chủ kiểm tra cả những tệp còn liên kết mà chính sách đọc cũ có thể ẩn khỏi quản trị viên. Nếu còn liên kết, máy chủ hủy toàn bộ lần xóa và trả về `PT409` với thông báo `Album still linked`. Nếu lỗi lặp lại sau khi tải lại, kiểm tra quyền đọc và cập nhật bảng `album_items` trước khi tiếp tục. Tránh xóa thủ công dòng kinh nghiệm vì khóa ngoại có thể xóa cả ảnh và video liên quan.

## Kiểm thử cục bộ

Sau khi cài các gói bằng `npm ci`, chạy `npm test` trong thư mục gốc. PGlite dùng dữ liệu giả trong bộ nhớ và không kết nối Supabase thật. Lệnh sau kiểm tra riêng quyền truy cập, xung đột khi sửa và khả năng hoàn tác khi gặp lỗi giữa chừng.

```powershell
node --test supabase/tests/portfolio-owner.cjs
```
