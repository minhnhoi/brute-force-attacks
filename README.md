# BRUTE-FORCE ATTACKS

**BRUTE-FORCE ATTACKS** là một ứng dụng local-first dùng để tấn công vét cạn chiếm quyền truy cập cho các tệp nén thuộc quyền sở hữu của người dùng. Dự án tập trung vào giao diện trực quan, theo dõi tiến trình thời gian thực, khả năng lưu/khôi phục trạng thái làm việc và trải nghiệm desktop thông qua Electron.

README này chỉ giới thiệu tổng quan sản phẩm, công nghệ và kiến trúc. Tài liệu không bao gồm lệnh cài đặt, lệnh chạy, hướng dẫn build, cấu hình máy cá nhân, endpoint chi tiết, ví dụ kiểm thử mật khẩu hoặc bất kỳ thông tin triển khai nhạy cảm nào.

---

## Mục tiêu dự án

Dự án được xây dựng với mục tiêu tạo một công cụ chạy cục bộ, có giao diện dễ quan sát và phù hợp cho các tình huống khôi phục tệp hợp lệ. Thay vì chỉ hiển thị kết quả cuối cùng, ứng dụng cung cấp bảng điều khiển theo dõi quá trình xử lý, trạng thái kết nối, thống kê hiệu năng, log hệ thống và cơ chế backup tiến trình.

Các mục tiêu chính:

- Cung cấp giao diện quản lý tệp nén thân thiện, có hỗ trợ kéo thả tệp.
- Theo dõi tiến trình xử lý theo thời gian thực.
- Hỗ trợ lưu lại trạng thái để có thể tiếp tục công việc sau khi bị gián đoạn.
- Tách rõ giao diện, backend và engine xử lý để dễ bảo trì.
- Cho phép đóng gói thành ứng dụng desktop chạy cục bộ.
- Hạn chế lưu dữ liệu nhạy cảm vào source code hoặc repository.

---

## Phạm vi sử dụng có trách nhiệm

Ứng dụng chỉ nên được sử dụng trong phạm vi hợp pháp, ví dụ như khôi phục quyền truy cập cho tệp của chính bạn, tệp trong môi trường học tập được cho phép, hoặc tệp thuộc hệ thống nội bộ mà bạn được giao quyền kiểm tra.

Không nên sử dụng dự án cho các mục đích truy cập trái phép, vượt quyền, khai thác dữ liệu của người khác hoặc kiểm tra những tệp không thuộc quyền sở hữu/quản lý của bạn.

---

## Tính năng nổi bật

### Giao diện quản lý tệp nén

Ứng dụng có khu vực chọn tệp trực quan, hỗ trợ hiển thị thông tin cơ bản của tệp như tên tệp, kích thước, định dạng và mã công việc. Giao diện được thiết kế theo phong cách terminal/dashboard, phù hợp với các công cụ kỹ thuật nhưng vẫn dễ theo dõi.

### Theo dõi tiến trình thời gian thực

Hệ thống hiển thị các chỉ số như tổng số lượt đã kiểm tra, tốc độ xử lý, thời gian đã chạy, độ dài hiện tại và phần trăm tiến trình. Các dữ liệu này được cập nhật liên tục thông qua kết nối thời gian thực giữa backend và frontend.

### Hai chế độ xử lý chính

Ứng dụng hỗ trợ cấu hình quá trình kiểm tra theo phạm vi ký tự tùy chỉnh hoặc theo danh sách dữ liệu do người dùng cung cấp. Việc tách chế độ giúp giao diện rõ ràng hơn, dễ kiểm soát phạm vi xử lý và dễ theo dõi trạng thái từng phiên làm việc.

### Tùy chỉnh phạm vi kiểm tra

Người dùng có thể cấu hình nhóm ký tự, độ dài tối thiểu/tối đa, ký tự tùy chỉnh và giá trị bắt đầu. Cơ chế giá trị bắt đầu giúp ứng dụng có thể tiếp tục từ một mốc cụ thể thay vì quay lại trạng thái ban đầu.

### Backup và import tiến trình

Dự án có cơ chế xuất backup để lưu trạng thái làm việc hiện tại. Backup có thể bao gồm tệp mục tiêu, cấu hình giao diện, chế độ xử lý, tiến trình, thời gian đã chạy và thông tin để khôi phục phiên làm việc. Khi import lại, giao diện có thể tự điền dữ liệu cần thiết và tiếp tục từ trạng thái đã lưu.

### Reset sạch trạng thái

Ứng dụng có cơ chế reset để đưa backend và giao diện về trạng thái gần giống lần mở mới. Cơ chế này hỗ trợ dọn dữ liệu tạm, trạng thái công việc trong bộ nhớ và dữ liệu local của giao diện.

### Tích hợp desktop bằng Electron

Dự án có lớp Electron để chạy dưới dạng ứng dụng desktop. Electron đóng vai trò mở giao diện, quản lý vòng đời cửa sổ và hỗ trợ khởi động backend cục bộ khi ứng dụng được mở.

### Ghi log và xử lý lỗi

Hệ thống có log phục vụ việc quan sát trạng thái kết nối, tiến trình engine, lỗi backend và lỗi khi chạy trong môi trường desktop. Log được thiết kế để hỗ trợ debug nội bộ mà không cần hiển thị quá nhiều thông tin kỹ thuật cho người dùng cuối.

---

## Công nghệ sử dụng

| Thành phần | Công nghệ | Vai trò |
|---|---|---|
| Frontend | HTML5, CSS3, JavaScript thuần | Xây dựng giao diện dashboard, xử lý thao tác người dùng, cập nhật thống kê và quản lý trạng thái UI. |
| Realtime Client | Socket.IO Client | Nhận dữ liệu tiến trình, log và trạng thái xử lý từ backend theo thời gian thực. |
| Backend | Python, Flask | Cung cấp lớp API nội bộ, quản lý upload, reset trạng thái, backup/import và giao tiếp với engine xử lý. |
| Realtime Backend | Flask-SocketIO, python-socketio, simple-websocket | Phát sự kiện thời gian thực từ backend sang frontend. |
| Engine xử lý | C++ | Thực hiện phần xử lý hiệu năng cao, hỗ trợ đa luồng và phát trạng thái tiến trình về backend. |
| Desktop Wrapper | Electron | Đóng gói trải nghiệm web thành ứng dụng desktop cục bộ. |
| Desktop Packaging | electron-builder | Hỗ trợ tạo bản ứng dụng desktop cho môi trường Windows. |
| Runtime Tools | 7-Zip, WinRAR, UnRAR integration | Hỗ trợ tương tác với nhiều định dạng tệp nén phổ biến trong môi trường local. |
| Quản lý package | Node.js ecosystem | Quản lý phụ thuộc frontend/desktop và script hỗ trợ nội bộ. |

---

## Kiến trúc tổng quan

Dự án được chia thành nhiều lớp để dễ bảo trì:

1. **Frontend** hiển thị giao diện, nhận thao tác của người dùng và lắng nghe cập nhật realtime.
2. **Backend Flask** xử lý dữ liệu upload, quản lý phiên làm việc, tạo backup, import backup và điều phối engine.
3. **Engine C++** thực hiện tác vụ xử lý chính và trả về tiến trình theo dạng sự kiện.
4. **Socket.IO** truyền trạng thái từ backend về giao diện mà không cần reload trang.
5. **Electron** bọc toàn bộ trải nghiệm thành app desktop, đồng thời hỗ trợ quản lý backend khi chạy bản đóng gói.

Luồng hoạt động ở mức khái niệm:

**Người dùng → Giao diện → Backend cục bộ → Engine xử lý → Sự kiện realtime → Giao diện cập nhật tiến trình**

---

## Cấu trúc thư mục chính

| Thư mục / tệp | Mục đích |
|---|---|
| `frontend/` | Chứa giao diện người dùng, style, script xử lý UI và tài nguyên frontend. |
| `backend/` | Chứa backend Flask, cấu hình runtime, xử lý upload, backup, import và cầu nối tới engine. |
| `engine/` | Chứa engine C++ và thành phần xử lý hiệu năng cao. |
| `electron/` | Chứa phần khởi tạo cửa sổ desktop và quản lý backend khi chạy bằng Electron. |
| `scripts/` | Chứa các script hỗ trợ nội bộ cho quá trình chuẩn bị tài nguyên. |
| `wordlists/` | Chứa dữ liệu danh sách mẫu hoặc thư mục dành cho dữ liệu tùy chỉnh. |
| `logs/` | Khu vực log runtime, chỉ phục vụ debug nội bộ. |
| `backend/uploads/` | Khu vực tạm cho tệp người dùng đưa vào ứng dụng. |
| `backend/results/` | Khu vực kết quả runtime được sinh ra trong quá trình xử lý. |
| `backend/temp/` | Khu vực dữ liệu tạm trong quá trình chạy. |

Các thư mục runtime như upload, kết quả, log và dữ liệu tạm không nên đưa lên repository công khai vì có thể chứa thông tin riêng tư hoặc dữ liệu phát sinh từ máy người dùng.

---

## Định dạng tệp được định hướng hỗ trợ

Dự án được thiết kế để làm việc với nhiều định dạng tệp nén phổ biến trong môi trường local, bao gồm các nhóm như ZIP, 7Z, RAR và một số định dạng archive khác. Khả năng xử lý thực tế có thể phụ thuộc vào môi trường chạy và công cụ archive cục bộ có sẵn trên máy.

---

## Thiết kế giao diện

Giao diện sử dụng phong cách terminal hiện đại, nền tối, điểm nhấn neon và các khối thông tin rõ ràng. Bố cục chính được chia theo các khu vực:

- Khu vực chọn tệp mục tiêu.
- Khu vực chọn chế độ xử lý.
- Khu vực cấu hình phạm vi kiểm tra.
- Khu vực điều khiển tiến trình.
- Khu vực backup/import/reset.
- Khu vực thống kê realtime.
- Khu vực log hệ thống.
- Khu vực hiển thị kết quả khi hoàn tất.

Thiết kế này giúp người dùng dễ quan sát trạng thái hiện tại mà không cần mở nhiều cửa sổ phụ.

---

## Xử lý dữ liệu và quyền riêng tư

Dự án ưu tiên mô hình local-first. Các thao tác xử lý chính được định hướng chạy trong môi trường cục bộ thay vì phụ thuộc vào dịch vụ cloud bên ngoài.

Một số lưu ý về dữ liệu:

- Tệp người dùng đưa vào ứng dụng có thể được lưu tạm trong thư mục runtime.
- Backup có thể chứa tệp gốc, cấu hình xử lý và tiến trình, vì vậy cần được xem như dữ liệu nhạy cảm.
- Log có thể chứa tên tệp, trạng thái lỗi hoặc thông tin môi trường, do đó không nên công khai khi không cần thiết.
- Dữ liệu tùy chỉnh do người dùng cung cấp có thể phản ánh thói quen đặt tên hoặc thông tin cá nhân, vì vậy nên giữ riêng tư.
- Các thư mục sinh ra khi chạy ứng dụng nên được loại khỏi repository công khai.

---

## Các nội dung được cố ý loại khỏi README

Để tránh lộ thông tin nhạy cảm và tránh biến README thành tài liệu vận hành chi tiết, tài liệu này không bao gồm:

- Lệnh cài đặt package.
- Lệnh chạy backend/frontend.
- Lệnh build app desktop.
- Đường dẫn tuyệt đối trên máy cá nhân.
- Cấu hình môi trường cụ thể.
- Endpoint API chi tiết.
- Ví dụ kiểm thử mật khẩu.
- Gợi ý tối ưu tốc độ xử lý.
- Thông tin tài khoản, token, key, secret hoặc dữ liệu riêng tư.

---

## Gợi ý quản lý repository

Khi đưa project lên repository công khai, nên giữ repository sạch và tránh đẩy các dữ liệu phát sinh trong quá trình chạy. Các nhóm dữ liệu nên được loại khỏi source control gồm:

- Thư mục phụ thuộc cài đặt tự động.
- Thư mục build, release hoặc bản đóng gói.
- File log.
- Dữ liệu upload tạm.
- Kết quả runtime.
- Dữ liệu temp/cache.
- File cấu hình chứa thông tin riêng tư.
- Backup do ứng dụng tạo ra.
- Danh sách dữ liệu tùy chỉnh có thể chứa thông tin nhạy cảm.

---

## Điểm mạnh của dự án

- Kiến trúc tách lớp rõ ràng giữa giao diện, backend và engine.
- Có cập nhật realtime thay vì chỉ xử lý một chiều.
- Có cơ chế backup/import giúp tránh mất tiến trình khi bị gián đoạn.
- Hỗ trợ trải nghiệm desktop mà vẫn giữ nền tảng web dễ phát triển.
- Có cơ chế reset giúp làm sạch trạng thái runtime.
- Giao diện trực quan, phù hợp demo đồ án hoặc trình bày sản phẩm kỹ thuật.

---

## Hạn chế hiện tại

- Hiệu năng thực tế phụ thuộc vào môi trường máy, công cụ archive cục bộ, kích thước tệp và cấu hình xử lý.
- Một số tính năng có thể hoạt động khác nhau giữa chế độ web nội bộ và bản desktop đóng gói.
- Log runtime cần được quản lý cẩn thận nếu dùng trong môi trường công khai.
- Backup tiến trình tiện lợi nhưng có thể chứa dữ liệu nhạy cảm, cần bảo quản như file riêng tư.

---

## Định hướng phát triển

Một số hướng có thể mở rộng trong tương lai:

- Bổ sung màn hình lịch sử phiên làm việc rõ ràng hơn.
- Thêm cơ chế phân loại log theo mức độ quan trọng.
- Cải thiện giao diện responsive cho nhiều kích thước màn hình.
- Bổ sung xác nhận an toàn trước khi xuất backup có chứa tệp gốc.
- Tăng khả năng kiểm tra tính hợp lệ của backup trước khi import.
- Tách rõ chế độ demo và chế độ xử lý thực tế.
- Thêm lớp cảnh báo khi người dùng chuẩn bị public dữ liệu runtime.

---

## Ghi chú bảo mật

README này được viết theo hướng giới thiệu sản phẩm và công nghệ, không phải tài liệu hướng dẫn vận hành chi tiết. Mọi dữ liệu liên quan tới tệp người dùng, backup, log, cấu hình máy cá nhân hoặc kết quả runtime cần được xem là dữ liệu riêng tư và không nên đưa lên repository công khai.

---

## Tuyên bố sử dụng

YSt Adaptive Tools chỉ nên được sử dụng trong các tình huống hợp pháp và được cho phép. Người sử dụng chịu trách nhiệm đảm bảo rằng mọi tệp được đưa vào ứng dụng đều thuộc quyền sở hữu của mình hoặc được cấp quyền kiểm tra hợp lệ.
