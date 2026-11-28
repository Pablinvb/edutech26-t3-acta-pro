/** Solo IDs públicos de archivos PLAUD, sin nombres, tokens ni texto. */
export function idsFromCli(text) {
  return [...new Set(text.match(/\bf_[a-f0-9]{32}\b/g) ?? [])];
}
export function validCloudImport(data) {
  return !!data && typeof data === "object" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(data.meetingId || "") &&
    /^f_[a-f0-9]{32}$/.test(data.fileId || "") &&
    typeof data.seconds === "number" && Number.isFinite(data.seconds) &&
    data.seconds > 0 && data.seconds <= 43200 && data.confirmedConsent === true;
}

/** El listado oficial usa columnas de anchura fija para ID y nombre. */
export function grabacionesDelCli(texto) {
  const filas = new Map();
  for (const linea of texto.split(/\r?\n/)) {
    const partes = /^\s*(f_[a-f0-9]{32})  (.{36})  (\S+)\s+(\S+)\s*$/.exec(linea);
    if (!partes) continue;
    const [, id, titulo, fecha, tiempo] = partes;
    const d = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(tiempo);
    const seconds = d ? Number(d[1] || 0) * 3600 + Number(d[2] || 0) * 60 + Number(d[3] || 0) : null;
    filas.set(id, { id, title: titulo.trim() || "Grabación sin título",
      date: /^\d{4}-\d{2}-\d{2}$/.test(fecha) ? fecha : null, seconds });
  }
  const n = /Files on this page:\s*(\d+)/i.exec(texto);
  if (!n || Number(n[1]) !== filas.size) throw new Error("Formato de listado no reconocido.");
  return [...filas.values()];
}
