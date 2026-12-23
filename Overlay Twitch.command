#!/bin/sh
# Mac et Linux
cd "$(dirname "$0")" || exit 1
NODE=node
if ! node -e "process.exit(+process.versions.node.split('.')[0]<18?1:0)" 2>/dev/null; then
  NODE=moteur/bin/node
  if [ ! -x "$NODE" ]; then
    echo "Premier lancement : téléchargement du moteur Node.js..."
    [ "$(uname)" = Darwin ] && os=darwin || os=linux
    case "$(uname -m)" in arm64|aarch64) arch=arm64 ;; *) arch=x64 ;; esac
    mkdir -p moteur
    curl -fL# -o moteur/node.tgz "https://nodejs.org/dist/v24.24.0/node-v24.24.0-$os-$arch.tar.gz" &&
      tar -xzf moteur/node.tgz -C moteur --strip-components=1 || { echo "Téléchargement impossible. Vérifie ta connexion internet, puis relance."; exit 1; }
    rm moteur/node.tgz
  fi
fi
exec "$NODE" serveur.mjs
