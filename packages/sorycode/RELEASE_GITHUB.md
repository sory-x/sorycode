# Publier le CLI SoryCode sur GitHub Releases

Ce guide documente la publication automatisee du CLI `sorycode` en tant qu'archive telechargeable.

## Principe

Le systeme de release est entierement automatise via GitHub Actions. Pas de manipulation manuelle de tags ou de versions.

## Lancer une release

Depuis la racine du projet :

```sh
bash script/release patch   # increment patch (0.0.1 -> 0.0.2)
bash script/release minor   # increment minor (0.1.0 -> 0.2.0)
bash script/release major   # increment major (1.0.0 -> 2.0.0)
```

Ce script declenche le workflow GitHub Actions `.github/workflows/publish.yml` qui :

1. Calcule automatiquement la prochaine version (basee sur npm latest + bump)
2. Cree un tag `vX.Y.Z` et une release draftee
3. Build le binaire CLI pour toutes les plateformes (linux/darwin/windows x64/arm64, baseline, musl)
4. Upload les archives (`.tar.gz`, `.zip`) et `install.sh` sur la release
5. Publie sur npm, Docker, AUR, Homebrew

## Installer la derniere version

```bash
curl -fsSL https://github.com/sory-x/sorycode/releases/latest/download/install.sh | sh
```

Ou une version specifique :

```bash
curl -fsSL https://github.com/sory-x/sorycode/releases/download/v0.0.7/install.sh | bash -s -- --version 0.0.7
```

## Structure des assets

Chaque release contient :

- `install.sh` — script d'installation universel
- `sorycode-linux-x64.tar.gz` — Linux x86_64 (AVX2)
- `sorycode-linux-x64-baseline.tar.gz` — Linux x86_64 (sans AVX2)
- `sorycode-linux-arm64.tar.gz` — Linux ARM64
- `sorycode-linux-arm64-musl.tar.gz` — Linux ARM64 (Alpine/musl)
- `sorycode-linux-x64-musl.tar.gz` — Linux x86_64 (Alpine/musl)
- `sorycode-darwin-x64.zip` — macOS Intel
- `sorycode-darwin-arm64.zip` — macOS Apple Silicon
- `sorycode-windows-x64.zip` — Windows x64

## Commande de debug

Pour builder et uploader manuellement sur la release existante (en cas d'echec CI) :

```bash
cd packages/sorycode
SORYCODE_VERSION=X.Y.Z SORYCODE_RELEASE=true bun script/build.ts --single
```