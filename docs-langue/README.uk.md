<p align="center">
  <a href="https://sorycode.ai">
    <picture>
      <source srcset="packages/console/app/src/asset/logo-ornate-dark.svg" media="(prefers-color-scheme: dark)">
      <source srcset="packages/console/app/src/asset/logo-ornate-light.svg" media="(prefers-color-scheme: light)">
      <img src="packages/console/app/src/asset/logo-ornate-light.svg" alt="SoryCode logo">
    </picture>
  </a>
</p>
<p align="center">AI-агент для програмування з відкритим кодом.</p>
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

### Встановлення

```bash
# YOLO
curl -fsSL https://sorycode.ai/install | bash

# Менеджери пакетів
npm i -g sorycode-ai@latest        # або bun/pnpm/yarn
scoop install sorycode             # Windows
choco install sorycode             # Windows
brew install sorycode-ai/tap/sorycode # macOS і Linux (рекомендовано, завжди актуально)
brew install sorycode              # macOS і Linux (офіційна формула Homebrew, оновлюється рідше)
sudo pacman -S sorycode            # Arch Linux (Stable)
paru -S sorycode-bin               # Arch Linux (Latest from AUR)
mise use -g sorycode               # Будь-яка ОС
nix run nixpkgs#sorycode           # або github:sorycode-ai/sorycode для найновішої dev-гілки
```

> [!TIP]
> Перед встановленням видаліть версії старші за 0.1.x.

### Десктопний застосунок (BETA)

SoryCode також доступний як десктопний застосунок. Завантажуйте напряму зі [сторінки релізів](https://github.com/sorycode-ai/sorycode/releases) або [sorycode.ai/download](https://sorycode.ai/download).

| Платформа             | Завантаження                       |
| --------------------- | ---------------------------------- |
| macOS (Apple Silicon) | `sorycode-desktop-mac-arm64.dmg`   |
| macOS (Intel)         | `sorycode-desktop-mac-x64.dmg`     |
| Windows               | `sorycode-desktop-windows-x64.exe` |
| Linux                 | `.deb`, `.rpm` або AppImage        |

```bash
# macOS (Homebrew)
brew install --cask sorycode-desktop
# Windows (Scoop)
scoop bucket add extras; scoop install extras/sorycode-desktop
```

#### Каталог встановлення

Скрипт встановлення дотримується такого порядку пріоритету для шляху встановлення:

1. `$SORYCODE_INSTALL_DIR` - Користувацький каталог встановлення
2. `$XDG_BIN_DIR` - Шлях, сумісний зі специфікацією XDG Base Directory
3. `$HOME/bin` - Стандартний каталог користувацьких бінарників (якщо існує або його можна створити)
4. `$HOME/.sorycode/bin` - Резервний варіант за замовчуванням

```bash
# Приклади
SORYCODE_INSTALL_DIR=/usr/local/bin curl -fsSL https://sorycode.ai/install | bash
XDG_BIN_DIR=$HOME/.local/bin curl -fsSL https://sorycode.ai/install | bash
```

### Агенти

SoryCode містить два вбудовані агенти, між якими можна перемикатися клавішею `Tab`.

- **build** - Агент за замовчуванням із повним доступом для завдань розробки
- **plan** - Агент лише для читання для аналізу та дослідження коду
  - За замовчуванням забороняє редагування файлів
  - Запитує дозвіл перед запуском bash-команд
  - Ідеально підходить для дослідження незнайомих кодових баз або планування змін

Також доступний допоміжний агент **general** для складного пошуку та багатокрокових завдань.
Він використовується всередині системи й може бути викликаний у повідомленнях через `@general`.

Дізнайтеся більше про [agents](https://sorycode.ai/docs/agents).

### Документація

Щоб дізнатися більше про налаштування SoryCode, [**перейдіть до нашої документації**](https://sorycode.ai/docs).

### Внесок

Якщо ви хочете зробити внесок в SoryCode, будь ласка, прочитайте нашу [документацію для контриб'юторів](./CONTRIBUTING.md) перед надсиланням pull request.

### Проєкти на базі SoryCode

Якщо ви працюєте над проєктом, пов'язаним з SoryCode, і використовуєте "sorycode" у назві, наприклад "sorycode-dashboard" або "sorycode-mobile", додайте примітку до свого README.
Уточніть, що цей проєкт не створений командою SoryCode і жодним чином не афілійований із нами.

### FAQ

#### Чим це відрізняється від Claude Code?

За можливостями це дуже схоже на Claude Code. Ось ключові відмінності:

- 100% open source
- Немає прив'язки до конкретного провайдера. Ми рекомендуємо моделі, які надаємо через [SoryCode Zen](https://sorycode.ai/zen), але SoryCode також працює з Claude, OpenAI, Google і навіть локальними моделями. З розвитком моделей різниця між ними зменшуватиметься, а ціни падатимуть, тому незалежність від провайдера має значення.
- Підтримка LSP з коробки
- Фокус на TUI. SoryCode створено користувачами neovim та авторами [terminal.shop](https://terminal.shop); ми й надалі розширюватимемо межі можливого в терміналі.
- Клієнт-серверна архітектура. Наприклад, це дає змогу запускати SoryCode на вашому комп'ютері й керувати ним віддалено з мобільного застосунку, тобто TUI-фронтенд - лише один із можливих клієнтів.

---

**Приєднуйтеся до нашої спільноти** [Discord](https://discord.gg/sorycode) | [X.com](https://x.com/sorycode)
