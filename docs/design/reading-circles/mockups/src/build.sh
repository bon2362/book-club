#!/bin/sh
# Собирает страницу public/prototypes/reading-circles.html из частей в этой папке
cd "$(dirname "$0")" || exit 1
OUT=../../../../../public/prototypes/reading-circles.html
{ printf '<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>Круги без матчинга · макеты</title><style>'; cat style.css; printf '</style><div id="app"><div id="nav"></div><div id="main"></div></div><div id="toast" role="status"></div><script>const D='; cat data.json; printf ';\n'; cat engine.js views.js scenes.js intro.js app.js; printf '</script></html>\n'; } > "$OUT"
