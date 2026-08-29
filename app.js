/* Fix Subs — corrección de codificación de subtítulos, 100% en el navegador.
   Puerto a JS de la lógica de fix_sub.py, con detección de BOM y diagnóstico. */

// ---------------------------------------------------------------------------
// Windows-1252
// ---------------------------------------------------------------------------
// TextDecoder sabe leer cp1252, pero TextEncoder SOLO escribe UTF-8, así que el
// mapa inverso (carácter -> byte) hay que armarlo a mano. El tramo 0x80-0x9F es
// el único que no se deriva de Latin-1. Los cinco huecos sin asignar (0x81, 0x8D,
// 0x8F, 0x90, 0x9D) van a su valor crudo, igual que el decoder de la spec WHATWG:
// si se saltean, todo el mapa se corre.
const CP1252_HIGH_CP = [
  0x20ac, 0x0081, 0x201a, 0x0192, 0x201e, 0x2026, 0x2020, 0x2021,
  0x02c6, 0x2030, 0x0160, 0x2039, 0x0152, 0x008d, 0x017d, 0x008f,
  0x0090, 0x2018, 0x2019, 0x201c, 0x201d, 0x2022, 0x2013, 0x2014,
  0x02dc, 0x2122, 0x0161, 0x203a, 0x0153, 0x009d, 0x017e, 0x0178,
];

const CP1252_HIGH = String.fromCharCode(...CP1252_HIGH_CP);

const CP1252_TO_BYTE = (() => {
  const map = new Map();
  for (let b = 0; b < 256; b++) {
    const cp = b >= 0x80 && b <= 0x9f ? CP1252_HIGH_CP[b - 0x80] : b;
    map.set(cp, b);
  }
  return map;
})();

/** Codifica a Windows-1252. Con fatal=true tira si algún carácter no entra. */
function encodeCp1252(text, fatal = false) {
  const out = new Uint8Array(text.length);
  const perdidos = new Set();
  for (let i = 0; i < text.length; i++) {
    const byte = CP1252_TO_BYTE.get(text.charCodeAt(i));
    if (byte === undefined) {
      if (fatal) throw new RangeError("carácter fuera de cp1252: " + text[i]);
      perdidos.add(text[i]);
      out[i] = 0x3f; // '?'
    } else {
      out[i] = byte;
    }
  }
  return { bytes: out, perdidos: [...perdidos] };
}

const encodeUtf8 = (text) => new TextEncoder().encode(text);
const decodeCp1252 = (bytes) => new TextDecoder("windows-1252").decode(bytes);

// ---------------------------------------------------------------------------
// Mojibake
// ---------------------------------------------------------------------------
// Texto UTF-8 leido como cp1252 deja rastros muy reconocibles: un byte lider
// (C3/C2/E2 -> "Ã" "Â" "â") seguido del render cp1252 de un byte de
// continuación (0x80-0xBF).
const CONTINUACION =
  CP1252_HIGH +
  Array.from({ length: 32 }, (_, i) => String.fromCharCode(0xa0 + i)).join("");

const RE_MOJIBAKE = new RegExp(
  "[ÃÂâ][" + CONTINUACION.replace(/[\]\\^-]/g, "\\$&") + "]",
  "g"
);

const puntajeMojibake = (text) => (text.match(RE_MOJIBAKE) || []).length;

/** Revierte el equivalente de text.encode('cp1252').decode('utf-8') de fix_sub.py. */
function revertirUnaVez(text) {
  const { bytes } = encodeCp1252(text, true);
  return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
}

/** Aplica la reversión mientras mejore. El doble mojibake existe, de ahí el bucle. */
function repararMojibake(text) {
  let actual = text;
  let pasadas = 0;
  while (pasadas < 3) {
    const puntaje = puntajeMojibake(actual);
    if (puntaje === 0) break;
    let siguiente;
    try {
      siguiente = revertirUnaVez(actual);
    } catch {
      break; // no era mojibake reversible, dejarlo como está
    }
    if (puntajeMojibake(siguiente) >= puntaje) break;
    actual = siguiente;
    pasadas++;
  }
  return { texto: actual, pasadas };
}

// ---------------------------------------------------------------------------
// Detección de codificación
// ---------------------------------------------------------------------------
function detectar(buffer) {
  const b = new Uint8Array(buffer);

  if (b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) {
    return { enc: "utf-8-bom", texto: new TextDecoder("utf-8").decode(b) };
  }
  if (b[0] === 0xff && b[1] === 0xfe) {
    return { enc: "utf-16le", texto: new TextDecoder("utf-16le").decode(b) };
  }
  if (b[0] === 0xfe && b[1] === 0xff) {
    return { enc: "utf-16be", texto: new TextDecoder("utf-16be").decode(b) };
  }
  try {
    const texto = new TextDecoder("utf-8", { fatal: true }).decode(b);
    return { enc: "utf-8", texto };
  } catch {
    return { enc: "windows-1252", texto: decodeCp1252(b) };
  }
}

// ---------------------------------------------------------------------------
// Diagnóstico en castellano
// ---------------------------------------------------------------------------
const NOMBRE_ENC = {
  "utf-8-bom": "UTF-8 con BOM",
  "utf-8": "UTF-8 sin BOM",
  "windows-1252": "Windows-1252 (Latin-1)",
  "utf-16le": "UTF-16 LE",
  "utf-16be": "UTF-16 BE",
};

const tieneAcentos = (t) => /[^\x00-\x7F]/.test(t);

function diagnosticar(enc, texto, pasadasMojibake) {
  if (pasadasMojibake > 0) {
    return {
      nivel: "error",
      titulo: "Texto dañado (mojibake)",
      detalle:
        "Los acentos ya venían mal guardados en el archivo" +
        (pasadasMojibake > 1 ? " (codificado mal dos veces)" : "") +
        ": alguien lo abrió con la codificación equivocada y lo volvió a grabar así. " +
        "Se revirtió la conversión y el texto quedó sano.",
    };
  }
  switch (enc) {
    case "utf-8-bom":
      return {
        nivel: "ok",
        titulo: "Ya está bien",
        detalle:
          "UTF-8 con BOM. Cualquier reproductor moderno lo detecta solo. " +
          "No hace falta tocarlo, pero podés bajarlo igual si querés otro formato de salida.",
      };
    case "utf-8":
      return tieneAcentos(texto)
        ? {
            nivel: "warn",
            titulo: "UTF-8 sin BOM",
            detalle:
              "El archivo está bien por dentro, pero no tiene la marca (BOM) que le avisa al " +
              "reproductor cómo leerlo. Muchos players asumen Windows-1252 y por eso ves " +
              "niÃ±os en vez de niños. Agregarle el BOM lo resuelve sin cambiar una sola letra.",
          }
        : {
            nivel: "ok",
            titulo: "Sin caracteres especiales",
            detalle:
              "Es ASCII puro: no tiene acentos ni eñes, así que se ve igual con cualquier codificación.",
          };
    case "windows-1252":
      return {
        nivel: "warn",
        titulo: "Windows-1252 (Latin-1)",
        detalle:
          "Codificación vieja. Los reproductores y las webs que asumen UTF-8 muestran símbolos " +
          "rotos o rombos con signo de pregunta. Conviene pasarlo a UTF-8.",
      };
    default:
      return {
        nivel: "warn",
        titulo: NOMBRE_ENC[enc],
        detalle:
          "UTF-16 ocupa el doble y varios reproductores directamente no lo abren. " +
          "Pasarlo a UTF-8 es mucho más compatible.",
      };
  }
}

/** Recrea cómo se ve el archivo cuando el reproductor adivina mal. */
function simularProblema(texto, enc) {
  try {
    if (enc === "utf-8" || enc === "utf-8-bom") {
      return decodeCp1252(encodeUtf8(texto)); // el player asume cp1252
    }
    if (enc === "windows-1252") {
      const { bytes } = encodeCp1252(texto);
      return new TextDecoder("utf-8").decode(bytes); // el player asume UTF-8
    }
  } catch {
    /* si algo falla, no mostramos simulación */
  }
  return null;
}

/** Líneas de diálogo con acentos, para la vista previa. */
function lineasDeMuestra(texto, n = 3) {
  const candidatas = [];
  const respaldo = [];
  for (const linea of texto.split(/\r?\n/)) {
    const t = linea.trim();
    if (!t || /^\d+$/.test(t) || t.includes("-->")) continue;
    if (tieneAcentos(t)) candidatas.push(t);
    else if (respaldo.length < n) respaldo.push(t);
    if (candidatas.length >= n) break;
  }
  return candidatas.length ? candidatas : respaldo;
}

// ---------------------------------------------------------------------------
// Salida
// ---------------------------------------------------------------------------
function construirSalida(texto, modo) {
  if (modo === "cp1252") {
    const { bytes, perdidos } = encodeCp1252(texto);
    return { bytes, perdidos };
  }
  const utf8 = encodeUtf8(texto);
  if (modo === "utf8") return { bytes: utf8, perdidos: [] };

  const conBom = new Uint8Array(utf8.length + 3);
  conBom.set([0xef, 0xbb, 0xbf], 0);
  conBom.set(utf8, 3);
  return { bytes: conBom, perdidos: [] };
}

// ---------------------------------------------------------------------------
// Interfaz
// ---------------------------------------------------------------------------
const $ = (sel) => document.querySelector(sel);
const zona = $("#zona");
const input = $("#input");
const resultados = $("#resultados");
const panel = $("#panel");
const btnTodos = $("#descargar-todos");

let archivos = []; // { nombre, texto, enc, diag, previa }

const modoSalida = () => document.querySelector('input[name="salida"]:checked').value;
const pesoLegible = (n) => (n < 1024 ? n + " B" : (n / 1024).toFixed(0) + " KB");

async function procesar(files) {
  const nuevos = [];
  for (const file of files) {
    try {
      const { enc, texto } = detectar(await file.arrayBuffer());
      const { texto: sano, pasadas } = repararMojibake(texto);
      const diag = diagnosticar(enc, sano, pasadas);
      nuevos.push({
        nombre: file.name,
        peso: file.size,
        texto: sano,
        enc,
        pasadas,
        diag,
        // Si el archivo ya esta bien no hay nada malo que mostrar: simular una
        // falla al lado de un cartel verde solo confunde.
        antes:
          diag.nivel === "ok" ? null : pasadas > 0 ? texto : simularProblema(sano, enc),
      });
    } catch (err) {
      nuevos.push({ nombre: file.name, peso: file.size, error: String(err) });
    }
  }
  archivos = archivos.concat(nuevos);
  render();
}

function render() {
  resultados.innerHTML = "";
  panel.hidden = archivos.length === 0;
  btnTodos.hidden = archivos.filter((a) => !a.error).length < 2;

  archivos.forEach((a, i) => {
    const card = document.createElement("article");
    card.className = "card";

    if (a.error) {
      card.innerHTML = `<h3>${esc(a.nombre)}</h3>
        <p class="estado error">No se pudo leer: ${esc(a.error)}</p>`;
      resultados.append(card);
      return;
    }

    const muestraDespues = lineasDeMuestra(a.texto);
    const muestraAntes = a.antes ? lineasDeMuestra(a.antes) : [];
    const comparable =
      muestraAntes.length > 0 && muestraAntes.join("\n") !== muestraDespues.join("\n");

    card.innerHTML = `
      <header class="card-head">
        <div>
          <h3>${esc(a.nombre)}</h3>
          <p class="meta">${pesoLegible(a.peso)} &middot; detectado: ${NOMBRE_ENC[a.enc]}</p>
        </div>
        <span class="chip ${a.diag.nivel}">${esc(a.diag.titulo)}</span>
      </header>
      <p class="detalle">${esc(a.diag.detalle)}</p>
      ${
        comparable
          ? `<div class="previa">
               <div class="col mal">
                 <span class="rotulo">Como se ve ahora</span>
                 <pre>${esc(muestraAntes.join("\n"))}</pre>
               </div>
               <div class="col bien">
                 <span class="rotulo">Como va a verse</span>
                 <pre>${esc(muestraDespues.join("\n"))}</pre>
               </div>
             </div>`
          : muestraDespues.length
          ? `<div class="previa"><div class="col bien">
               <span class="rotulo">Muestra del contenido</span>
               <pre>${esc(muestraDespues.join("\n"))}</pre>
             </div></div>`
          : ""
      }
      <div class="acciones">
        <button class="descargar" data-i="${i}">Descargar corregido</button>
        <span class="aviso" data-aviso="${i}"></span>
      </div>`;
    resultados.append(card);
  });

  resultados.querySelectorAll(".descargar").forEach((btn) =>
    btn.addEventListener("click", () => descargar(archivos[+btn.dataset.i], +btn.dataset.i))
  );
}

function descargar(a, i) {
  // Mismo nombre que el original: el reproductor solo levanta el subtítulo
  // automáticamente si se llama igual que el video.
  const { bytes, perdidos } = construirSalida(a.texto, modoSalida());
  const url = URL.createObjectURL(new Blob([bytes], { type: "text/plain" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = a.nombre;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  const aviso = document.querySelector(`[data-aviso="${i}"]`);
  if (aviso) {
    aviso.textContent = perdidos.length
      ? `Ojo: ${perdidos.length} carácter(es) no existen en Windows-1252 y salieron como "?": ${perdidos.slice(0, 8).join(" ")}`
      : "Listo, fijate en tu carpeta de descargas.";
    aviso.className = perdidos.length ? "aviso warn" : "aviso ok";
  }
}

const esc = (s) =>
  s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));

// Eventos
input.addEventListener("change", (e) => {
  procesar([...e.target.files]);
  input.value = "";
});
zona.addEventListener("click", () => input.click());
zona.addEventListener("keydown", (e) => {
  if (e.key === "Enter" || e.key === " ") {
    e.preventDefault();
    input.click();
  }
});
["dragenter", "dragover"].forEach((ev) =>
  zona.addEventListener(ev, (e) => {
    e.preventDefault();
    zona.classList.add("activa");
  })
);
["dragleave", "drop"].forEach((ev) =>
  zona.addEventListener(ev, (e) => {
    e.preventDefault();
    if (ev === "dragleave" && zona.contains(e.relatedTarget)) return;
    zona.classList.remove("activa");
  })
);
zona.addEventListener("drop", (e) => procesar([...e.dataTransfer.files]));

btnTodos.addEventListener("click", async () => {
  for (let i = 0; i < archivos.length; i++) {
    if (archivos[i].error) continue;
    descargar(archivos[i], i);
    await new Promise((r) => setTimeout(r, 400)); // el navegador descarta descargas muy seguidas
  }
});

$("#limpiar").addEventListener("click", () => {
  archivos = [];
  render();
});
