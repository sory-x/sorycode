# Publier le CLI SoryCode sur GitHub Releases

Ce guide documente la publication du CLI `sorycode` sous forme d'archive téléchargeable depuis GitHub, avec un script d'installation public.

## Objectif

Publier une version comme `0.0.2` pour permettre cette installation:

```sh
curl -fsSL https://github.com/sory-x/sorycode/releases/download/v0.0.2/install.sh | sh
sorycode --version
```

## Prerequis

- Bun installe et fonctionnel.
- Acces au depot GitHub `sory-x/sorycode`.
- Un token GitHub ayant le droit de creer/modifier les releases.
- La version doit etre coherente dans le projet avant build.

Fichiers de version principaux:

- `packages/sorycode/package.json`
- `packages/desktop/package.json`
- `packages/desktop/src-tauri/tauri.conf.json`
- `bun.lock`

## 1. Preparer la version

Exemple pour publier `0.0.2`:

```sh
cd /home/sory/Bureau/sorycode-dev
rg '"version": "0.0.2"|0.0.2' packages/sorycode/package.json packages/desktop/package.json packages/desktop/src-tauri/tauri.conf.json bun.lock
```

Si la version n'est pas encore a jour, la modifier avant de builder.

## 2. Verifier le CLI avant publication

Les tests/typechecks doivent etre lances depuis les dossiers de packages, pas depuis la racine.

```sh
cd /home/sory/Bureau/sorycode-dev/packages/sorycode
bun typecheck
```

Pour verifier l'interface desktop liee au meme coeur:

```sh
cd /home/sory/Bureau/sorycode-dev/packages/app
bun typecheck
bun run build

cd /home/sory/Bureau/sorycode-dev/packages/ui
bun typecheck

cd /home/sory/Bureau/sorycode-dev/packages/desktop
bun typecheck
```

## 3. Builder le binaire CLI Linux

Pour generer uniquement le binaire de la machine courante:

```sh
cd /home/sory/Bureau/sorycode-dev/packages/sorycode
SORYCODE_VERSION=0.0.2 bun script/build.ts --single --skip-embed-web-ui
```

Le binaire attendu est genere dans:

```txt
packages/sorycode/dist/sorycode-linux-x64/bin/sorycode
```

Verifier:

```sh
./dist/sorycode-linux-x64/bin/sorycode --version
```

La sortie doit afficher:

```txt
0.0.2
```

## 4. Preparer les assets GitHub Release

Creer un dossier local de release:

```sh
cd /home/sory/Bureau/sorycode-dev/packages/sorycode
mkdir -p release/0.0.2
cp dist/sorycode-linux-x64/bin/sorycode release/0.0.2/sorycode
chmod +x release/0.0.2/sorycode
tar -C release/0.0.2 -czf release/0.0.2/sorycode-linux-x64.tar.gz sorycode
```

Creer `release/0.0.2/install.sh`:

```sh
#!/usr/bin/env sh
set -eu

VERSION="${SORYCODE_VERSION:-0.0.2}"
BASE_URL="${SORYCODE_DOWNLOAD_BASE_URL:-https://github.com/sory-x/sorycode/releases/download}"
INSTALL_DIR="${SORYCODE_INSTALL_DIR:-/usr/local/bin}"
TMP_DIR="$(mktemp -d)"

cleanup() {
  rm -rf "$TMP_DIR"
}
trap cleanup EXIT

case "$(uname -s)-$(uname -m)" in
  Linux-x86_64|Linux-amd64)
    TARGET="linux-x64"
    ;;
  *)
    echo "Unsupported platform: $(uname -s) $(uname -m)" >&2
    exit 1
    ;;
esac

ARCHIVE="sorycode-${TARGET}.tar.gz"
URL="${BASE_URL}/v${VERSION}/${ARCHIVE}"

echo "Downloading ${URL}"
curl -fL --progress-bar "$URL" -o "$TMP_DIR/$ARCHIVE"
tar -xzf "$TMP_DIR/$ARCHIVE" -C "$TMP_DIR"
chmod +x "$TMP_DIR/sorycode"

if [ -w "$INSTALL_DIR" ]; then
  mv "$TMP_DIR/sorycode" "$INSTALL_DIR/sorycode"
else
  sudo mv "$TMP_DIR/sorycode" "$INSTALL_DIR/sorycode"
fi

echo "Installed: $("$INSTALL_DIR/sorycode" --version)"
```

Rendre le script executable et calculer les checksums:

```sh
chmod +x release/0.0.2/install.sh
sha256sum release/0.0.2/install.sh release/0.0.2/sorycode-linux-x64.tar.gz > release/0.0.2/SHA256SUMS
```

Assets attendus:

```txt
release/0.0.2/install.sh
release/0.0.2/sorycode-linux-x64.tar.gz
release/0.0.2/SHA256SUMS
```

## 5. Publier sur GitHub Releases

Le plus simple est d'utiliser `gh` si le CLI GitHub est connecte:

```sh
cd /home/sory/Bureau/sorycode-dev/packages/sorycode
gh release create v0.0.2 \
  release/0.0.2/install.sh \
  release/0.0.2/sorycode-linux-x64.tar.gz \
  release/0.0.2/SHA256SUMS \
  --repo sory-x/sorycode \
  --title "SoryCode 0.0.2" \
  --notes "Release CLI SoryCode 0.0.2"
```

Pour remplacer des assets deja publies:

```sh
gh release upload v0.0.2 \
  release/0.0.2/install.sh \
  release/0.0.2/sorycode-linux-x64.tar.gz \
  release/0.0.2/SHA256SUMS \
  --repo sory-x/sorycode \
  --clobber
```

Si `gh` n'est pas disponible, utiliser l'API GitHub avec `curl`, mais ne jamais ecrire le token dans un fichier versionne.

## 6. Verifier la release publique

Verifier que les assets sont accessibles sans token:

```sh
curl -fI https://github.com/sory-x/sorycode/releases/download/v0.0.2/install.sh
curl -fI https://github.com/sory-x/sorycode/releases/download/v0.0.2/sorycode-linux-x64.tar.gz
curl -fsSL https://github.com/sory-x/sorycode/releases/download/v0.0.2/SHA256SUMS
```

Tester l'installation:

```sh
curl -fsSL https://github.com/sory-x/sorycode/releases/download/v0.0.2/install.sh | sh
sorycode --version
```

La sortie attendue:

```txt
0.0.2
```

## 7. Installation manuelle si le script semble bloque

Le telechargement peut durer longtemps selon la connexion. Pour afficher une barre de progression:

```sh
curl -fL --progress-bar -o /tmp/sorycode-linux-x64.tar.gz https://github.com/sory-x/sorycode/releases/download/v0.0.2/sorycode-linux-x64.tar.gz
mkdir -p /tmp/sorycode-install
tar -xzf /tmp/sorycode-linux-x64.tar.gz -C /tmp/sorycode-install
chmod +x /tmp/sorycode-install/sorycode
sudo mv /tmp/sorycode-install/sorycode /usr/local/bin/sorycode
/usr/local/bin/sorycode --version
```

## 8. Verifier quel `sorycode` est lance

Si une ancienne installation desktop existe, `sorycode` peut pointer vers une autre cible.

```sh
command -v sorycode
readlink -f "$(command -v sorycode)"
sorycode --version
```

Installation correcte du CLI GitHub:

```txt
/usr/local/bin/sorycode
0.0.2
```

Si `command -v sorycode` retourne `/usr/bin/sorycode` et que ce fichier pointe vers `/opt/SoryCode/sorycode`, c'est l'ancienne alternative desktop. Installer le CLI dans `/usr/local/bin` corrige normalement le probleme car `/usr/local/bin` passe avant `/usr/bin` dans le `PATH` standard.

## 9. Notes sur npm

La publication npm utilise:

```sh
cd /home/sory/Bureau/sorycode-dev/packages/sorycode
SORYCODE_VERSION=0.0.2 bun script/publish.ts
```

Mais npm peut refuser avec `E403` si le token ne bypass pas la 2FA ou si le compte exige une validation OTP. GitHub Releases reste donc la voie la plus directe pour distribuer le CLI telechargeable publiquement.

## 10. Depannage rapide

Erreur `Unable to connect` pendant build:

- Cause probable: reseau bloque pendant la generation des snapshots/modeles.
- Relancer avec une connexion active ou utiliser les assets deja generes si disponibles.

Erreur `typescript@catalog failed to resolve` ou `ConnectionRefused downloading package manifest`:

- Cause probable: Bun tente de telecharger des dependances sans acces reseau.
- Relancer `bun install` quand le reseau est disponible.

Le script affiche seulement `Downloading ...`:

- L'ancien installateur utilisait `curl -fsSL`, silencieux.
- Utiliser la version avec `curl -fL --progress-bar`.

`sudo` demande le mot de passe:

- Normal si `/usr/local/bin` n'est pas modifiable par l'utilisateur courant.
- Entrer le mot de passe Linux, puis verifier avec `sorycode --version`.

