# Xoá nền xanh ảnh frame

Trang web tĩnh xoá nền xanh (chroma) cho ảnh PNG. Upload nhiều ảnh cùng lúc, xem trước nền trong suốt, tải từng ảnh hoặc tải tất cả dạng ZIP. Mọi bước xử lý chạy trong trình duyệt, ảnh không được gửi lên server.

## Chạy locally

```bash
cd remove_green
python3 -m http.server 8765
```

Mở http://localhost:8765. Không cần cài dependency hay build. Có thể mở thẳng `index.html`; nếu trình duyệt chặn Web Worker, trang tự chuyển sang xử lý trên main thread.

## Deploy

- Repo: https://github.com/twotnguyen/remove-green-web
- GitHub Pages: https://twotnguyen.github.io/remove-green-web/

Pages được cấu hình từ nhánh `main`, thư mục gốc. Mỗi lần push lên `main` thì Pages tự rebuild.

## Cấu trúc

- `green.js` — port của script `remove_green.py` (nằm ở thư mục cha, không nằm trong repo này): ngưỡng `R < 120, G > 150, B < 120`, bỏ vùng xanh dưới 1% ảnh, de-spill 5 vòng.
- `worker.js` — chạy thuật toán trong Web Worker để không chặn giao diện.
- `app.js` — upload, preview, tải từng PNG và đóng gói ZIP (ghi trực tiếp, không nén).
- `index.html`, `styles.css` — giao diện responsive.

## Cách dùng
Chọn ảnh hoặc kéo thả vào bất kỳ đâu trên trang. Ảnh kết quả đặt tên `<tên gốc>-transparent.png`; nút "Tải tất cả" tạo `transparent-frames.zip` với mỗi file được thêm tiền tố `01-`, `02-`... để trùng tên cũng không ghi đè.

## Giới hạn

- Chỉ nhận diện nền xanh theo ngưỡng trên; ảnh có họa tiết checkerboard bake sẵn trong pixel không tự chuyển thành trong suốt.
- Ảnh rất lớn (trên ~20 MP) mất nhiều thời gian hơn; Worker tránh treo giao diện nhưng decode/encode PNG vẫn chạy trên main thread.
