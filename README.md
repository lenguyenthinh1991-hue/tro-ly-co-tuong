# Trợ lý Cờ Tướng (Android, bong bóng nổi)

App hiện một bong bóng nổi trên mọi ứng dụng. Chạm bong bóng để mở bảng phân tích (bàn cờ, ý đồ đối thủ, nước đề xuất), bấm **—** để thu lại thành bong bóng.

Giao diện và engine nằm trong `app/src/main/assets/index.html`. Muốn sửa giao diện thì thay file này rồi build lại.

## Cách 1: Build APK trên GitHub (không cần cài gì)

1. Tạo tài khoản GitHub (miễn phí) và tạo một repository mới.
2. Tải toàn bộ thư mục này lên repository: bấm **Add file → Upload files**, kéo thả tất cả file và thư mục vào, kể cả thư mục `.github` và `gradle`.
   - Thư mục `.github` bị ẩn trên một số máy. Nếu không thấy, tạo file mới tên `.github/workflows/build-apk.yml` trên GitHub rồi dán nội dung file đó vào.
3. Mở tab **Actions**. Quá trình build tự chạy, mất khoảng 3 đến 5 phút.
4. Khi có dấu tick xanh, bấm vào lần chạy đó, kéo xuống mục **Artifacts** và tải **TroLyCoTuong-apk** (file zip chứa `app-debug.apk`).
5. Chép file APK vào điện thoại Samsung, mở ra để cài. Nếu được hỏi, cho phép “Cài ứng dụng không rõ nguồn gốc”.

## Cách 2: Android Studio

Mở thư mục này bằng Android Studio, chờ đồng bộ Gradle xong, rồi chọn **Build → Build APK(s)**.

## Dùng lần đầu

1. Mở app, bấm **Bật bong bóng**.
2. Android chuyển sang trang cài đặt: bật quyền **Hiển thị trên ứng dụng khác** cho Trợ lý Cờ Tướng, rồi quay lại app.
3. Bong bóng hiện ra. Mở app cờ của bạn, chạm bong bóng khi cần phân tích.
   - Kéo thanh tiêu đề để dời bảng lên xuống, bấm **⇕** để đổi chiều cao (50%, 70%, 90%).
   - Tắt bong bóng: bấm **✕** hoặc nút **Tắt** trên thông báo.

Mẹo cho Samsung: nếu bong bóng tự mất sau một lúc, vào Cài đặt → Ứng dụng → Trợ lý Cờ Tướng → Pin → chọn **Không hạn chế**.

## Engine Pikafish

Từ bản 1.2, app Trợ lý Cờ Tướng dùng [Pikafish](https://github.com/official-pikafish/Pikafish) (engine cờ tướng mã nguồn mở, dùng mạng NNUE) để tính nước tốt nhất. Engine JavaScript có sẵn trong trang vẫn được dùng để dò ý đồ và đe dọa cho phần giải thích, và làm dự phòng khi Pikafish không chạy được (máy không phải arm64, thế cờ không hợp lệ, engine bị lỗi).

- Workflow build Pikafish cho Android arm64 từ mã nguồn (commit ghi trong `PF_COMMIT` của `.github/workflows/build-apk.yml`), tải mạng `pikafish.nnue`, rồi đóng vào APK dưới dạng `lib/arm64-v8a/libpikafish.so` và `libpikafish_nnue.so`.
- Pikafish phát hành theo giấy phép GNU GPL v3. Mã nguồn của engine có tại https://github.com/official-pikafish/Pikafish.

## Engine Stockfish (app cờ vua)

Từ bản 1.2, app Trợ lý Cờ Vua dùng [Stockfish](https://github.com/official-stockfish/Stockfish) để tính nước tốt nhất, theo cùng cách như Pikafish ở trên: workflow build Stockfish cho Android arm64 từ commit `SF_COMMIT`, tải mạng NNUE, rồi đóng vào APK dưới dạng `libstockfish.so` (mạng NNUE đã nhúng sẵn trong file chạy). Stockfish phát hành theo giấy phép GNU GPL v3.

## Trợ lý Sudoku

Module `sudoku` (APK `TroLySudoku.apk`) dùng chung bong bóng, ghi màn hình và Trợ năng với hai app cờ.

- Giải từng bước theo kỹ thuật người giải: ô cuối cùng, chỉ một chỗ, ô chỉ còn một số, khóa theo khối/hàng/cột, nhóm cặp/bộ ba/bộ bốn (lộ và ẩn), X-Wing, Swordfish, Jellyfish, XY-Wing, XYZ-Wing. Khi các kỹ thuật này chưa đủ thì dùng thử và loại trừ. Mỗi gợi ý kèm các bước suy luận cần thiết.
- Đọc đề: căn chỉnh bằng hai góc lưới (và nút số 1, 9 nếu muốn tự điền). Ảnh từng ô được so với mẫu chữ số dựng sẵn, sau lần căn chỉnh đầu thì học thêm kiểu chữ của app. Số nháp nhỏ được bỏ qua.
- Báo số trùng, lưới vô nghiệm và chỉ ra ô nhiều khả năng điền sai.
