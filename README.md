# Fix Subs

Arregla la codificación de archivos de subtítulos: esos `.srt` que en el reproductor
muestran `niÃ±os` en vez de `niños`.

Todo el procesamiento pasa **dentro del navegador**. No hay servidor, no hay backend y
los archivos nunca se suben a ningún lado.

## Qué detecta

| Situación | Qué pasa |
|---|---|
| UTF-8 sin BOM | El archivo está bien, pero el player asume Windows-1252. Se le agrega el BOM. |
| Windows-1252 / Latin-1 | Codificación vieja. Se pasa a UTF-8. |
| Mojibake (`niÃ±os` guardado así) | Se revierte la conversión, incluso si se aplicó dos veces. |
| UTF-16 LE/BE | Se detecta por BOM y se pasa a UTF-8. |
| UTF-8 con BOM | Ya está bien, lo dice y no lo toca. |

Salidas disponibles: **UTF-8 con BOM** (por defecto), UTF-8 sin BOM, y Windows-1252 para
reproductores viejos de TV o DVD que ignoran el BOM.

El archivo descargado conserva el nombre original, porque el reproductor solo levanta el
subtítulo automáticamente si se llama igual que el video.

## Correr localmente

```sh
python -m http.server 8765
```

Y abrir <http://127.0.0.1:8765>. También funciona abriendo `index.html` directo con doble clic.

## Deploy en GitHub Pages

1. `git init && git add . && git commit -m "Fix Subs"`
2. Crear un repo vacío en <https://github.com/new>
3. `git remote add origin <url>` y `git push -u origin main`
4. En el repo: *Settings → Pages → Source: Deploy from a branch → `main` / `(root)`*

## Archivos

- `index.html`, `style.css`, `app.js` — la app web
- `fix_sub.py` — la versión por línea de comandos, para procesar una carpeta entera de una

## Nota sobre `app.js`

`TextDecoder` sabe leer Windows-1252, pero `TextEncoder` **solo** escribe UTF-8. Por eso el
mapa inverso (carácter → byte) está hecho a mano en `CP1252_HIGH_CP`. Los cinco huecos sin
asignar del tramo `0x80–0x9F` (`0x81`, `0x8D`, `0x8F`, `0x90`, `0x9D`) tienen que estar
presentes: si se saltean, todo el mapa se corre un lugar.
