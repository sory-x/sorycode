<p align="center">
  <a href="https://sorycode.ai">
    <picture>
      <source srcset="packages/console/app/src/asset/logo-ornate-dark.svg" media="(prefers-color-scheme: dark)">
      <source srcset="packages/console/app/src/asset/logo-ornate-light.svg" media="(prefers-color-scheme: light)">
      <img src="packages/console/app/src/asset/logo-ornate-light.svg" alt="SoryCode logo">
    </picture>
  </a>
</p>
<p align="center">Trợ lý lập trình AI mã nguồn mở.</p>
<p align="center">
  <a href="https://sorycode.ai/discord"><img alt="Discord" src="https://img.shields.io/discord/1391832426048651334?style=flat-square&label=discord" /></a>
  <a href="https://www.npmjs.com/package/sorycode-ai"><img alt="npm" src="https://img.shields.io/npm/v/sorycode-ai?style=flat-square" /></a>
  <a href="https://github.com/sorycode-ai/sorycode/actions/workflows/publish.yml"><img alt="Build status" src="https://img.shields.io/github/actions/workflow/status/sorycode-ai/sorycode/publish.yml?style=flat-square&branch=dev" /></a>
</p>

<p align="center">
  <a href="README.md">English</a> |
  <a href="README.zh.md">简体中文</a> |
  <a href="README.zht.md">繁體中文</a> |
  <a href="README.ko.md">한국어</a> |
  <a href="README.de.md">Deutsch</a> |
  <a href="README.es.md">Español</a> |
  <a href="README.fr.md">Français</a> |
  <a href="README.it.md">Italiano</a> |
  <a href="README.da.md">Dansk</a> |
  <a href="README.ja.md">日本語</a> |
  <a href="README.pl.md">Polski</a> |
  <a href="README.ru.md">Русский</a> |
  <a href="README.bs.md">Bosanski</a> |
  <a href="README.ar.md">العربية</a> |
  <a href="README.no.md">Norsk</a> |
  <a href="README.br.md">Português (Brasil)</a> |
  <a href="README.th.md">ไทย</a> |
  <a href="README.tr.md">Türkçe</a> |
  <a href="README.uk.md">Українська</a> |
  <a href="README.bn.md">বাংলা</a> |
  <a href="README.gr.md">Ελληνικά</a> |
  <a href="README.vi.md">Tiếng Việt</a>
</p>

[![SoryCode Terminal UI](packages/web/src/assets/lander/screenshot.png)](https://sorycode.ai)

---

### Cài đặt

```bash
# YOLO
curl -fsSL https://sorycode.ai/install | bash

# Các trình quản lý gói (Package managers)
npm i -g sorycode-ai@latest        # hoặc bun/pnpm/yarn
scoop install sorycode             # Windows
choco install sorycode             # Windows
brew install sorycode-ai/tap/sorycode # macOS và Linux (khuyên dùng, luôn cập nhật)
brew install sorycode              # macOS và Linux (công thức brew chính thức, ít cập nhật hơn)
sudo pacman -S sorycode            # Arch Linux (Bản ổn định)
paru -S sorycode-bin               # Arch Linux (Bản mới nhất từ AUR)
mise use -g sorycode               # Mọi hệ điều hành
nix run nixpkgs#sorycode           # hoặc github:sorycode-ai/sorycode cho nhánh dev mới nhất
```

> [!TIP]
> Hãy xóa các phiên bản cũ hơn 0.1.x trước khi cài đặt.

### Ứng dụng Desktop (BETA)

SoryCode cũng có sẵn dưới dạng ứng dụng desktop. Tải trực tiếp từ [trang releases](https://github.com/sorycode-ai/sorycode/releases) hoặc [sorycode.ai/download](https://sorycode.ai/download).

| Nền tảng              | Tải xuống                          |
| --------------------- | ---------------------------------- |
| macOS (Apple Silicon) | `sorycode-desktop-mac-arm64.dmg`   |
| macOS (Intel)         | `sorycode-desktop-mac-x64.dmg`     |
| Windows               | `sorycode-desktop-windows-x64.exe` |
| Linux                 | `.deb`, `.rpm`, hoặc AppImage      |

```bash
# macOS (Homebrew)
brew install --cask sorycode-desktop
# Windows (Scoop)
scoop bucket add extras; scoop install extras/sorycode-desktop
```

#### Thư mục cài đặt

Tập lệnh cài đặt tuân theo thứ tự ưu tiên sau cho đường dẫn cài đặt:

1. `$SORYCODE_INSTALL_DIR` - Thư mục cài đặt tùy chỉnh
2. `$XDG_BIN_DIR` - Đường dẫn tuân thủ XDG Base Directory Specification
3. `$HOME/bin` - Thư mục nhị phân tiêu chuẩn của người dùng (nếu tồn tại hoặc có thể tạo)
4. `$HOME/.sorycode/bin` - Mặc định dự phòng

```bash
# Ví dụ
SORYCODE_INSTALL_DIR=/usr/local/bin curl -fsSL https://sorycode.ai/install | bash
XDG_BIN_DIR=$HOME/.local/bin curl -fsSL https://sorycode.ai/install | bash
```

### Agents (Đại diện)

SoryCode bao gồm hai agent được tích hợp sẵn mà bạn có thể chuyển đổi bằng phím `Tab`.

- **build** - Agent mặc định, có toàn quyền truy cập cho công việc lập trình
- **plan** - Agent chỉ đọc dùng để phân tích và khám phá mã nguồn
  - Mặc định từ chối việc chỉnh sửa tệp
  - Hỏi quyền trước khi chạy các lệnh bash
  - Lý tưởng để khám phá các codebase lạ hoặc lên kế hoạch thay đổi

Ngoài ra còn có một subagent **general** dùng cho các tìm kiếm phức tạp và tác vụ nhiều bước.
Agent này được sử dụng nội bộ và có thể gọi bằng cách dùng `@general` trong tin nhắn.

Tìm hiểu thêm về [agents](https://sorycode.ai/docs/agents).

### Tài liệu

Để biết thêm thông tin về cách cấu hình SoryCode, [**hãy truy cập tài liệu của chúng tôi**](https://sorycode.ai/docs).

### Đóng góp

Nếu bạn muốn đóng góp cho SoryCode, vui lòng đọc [tài liệu hướng dẫn đóng góp](./CONTRIBUTING.md) trước khi gửi pull request.

### Xây dựng trên nền tảng SoryCode

Nếu bạn đang làm việc trên một dự án liên quan đến SoryCode và sử dụng "sorycode" như một phần của tên dự án, ví dụ "sorycode-dashboard" hoặc "sorycode-mobile", vui lòng thêm một ghi chú vào README của bạn để làm rõ rằng dự án đó không được xây dựng bởi đội ngũ SoryCode và không liên kết với chúng tôi dưới bất kỳ hình thức nào.

### Các câu hỏi thường gặp (FAQ)

#### SoryCode khác biệt thế nào so với Claude Code?

Về mặt tính năng, nó rất giống Claude Code. Dưới đây là những điểm khác biệt chính:

- 100% mã nguồn mở
- Không bị ràng buộc với bất kỳ nhà cung cấp nào. Mặc dù chúng tôi khuyên dùng các mô hình được cung cấp qua [SoryCode Zen](https://sorycode.ai/zen), SoryCode có thể được sử dụng với Claude, OpenAI, Google, hoặc thậm chí các mô hình chạy cục bộ. Khi các mô hình phát triển, khoảng cách giữa chúng sẽ thu hẹp lại và giá cả sẽ giảm, vì vậy việc không phụ thuộc vào nhà cung cấp là rất quan trọng.
- Hỗ trợ LSP ngay từ đầu
- Tập trung vào TUI (Giao diện người dùng dòng lệnh). SoryCode được xây dựng bởi những người dùng neovim và đội ngũ tạo ra [terminal.shop](https://terminal.shop); chúng tôi sẽ đẩy giới hạn của những gì có thể làm được trên terminal lên mức tối đa.
- Kiến trúc client/server. Chẳng hạn, điều này cho phép SoryCode chạy trên máy tính của bạn trong khi bạn điều khiển nó từ xa qua một ứng dụng di động, nghĩa là frontend TUI chỉ là một trong những client có thể dùng.

---

**Tham gia cộng đồng của chúng tôi** [Discord](https://discord.gg/sorycode) | [X.com](https://x.com/sorycode)
