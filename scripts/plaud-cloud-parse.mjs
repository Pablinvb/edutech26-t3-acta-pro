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
