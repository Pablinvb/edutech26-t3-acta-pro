import { Alert } from "@/components/ui/alert";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { Card, CardBody, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { formatDateTime } from "@/lib/utils";
import { etiquetaDeOrigen } from "@/lib/minutes-source";
import type { DocumentRecord, MinutesRecord, Signature } from "@/lib/types";

/** Lo que una versión del acta es, hoy, dentro del expediente. */
type Estado = "vigente_firmada" | "rectificada" | "pendiente_de_firmas" | "borrador";

const ETIQUETA: Record<Estado, { texto: string; tono: BadgeTone }> = {
  vigente_firmada: { texto: "Vigente · firmada", tono: "verified" },
  rectificada: { texto: "Rectificada", tono: "review" },
  pendiente_de_firmas: { texto: "Pendiente de firmas", tono: "info" },
  borrador: { texto: "Borrador", tono: "neutral" },
};

/**
 * Historial de versiones del acta, con sus firmas y sus documentos.
 *
 * ## Por qué existe
 *
 * Porque una rectificación **no sustituye** a la versión anterior. La firmada
 * sigue ahí, sellada, y la nueva se pone al lado. Si la pantalla enseñara solo
 * la última, el expediente parecería tener una sola acta y nadie podría ver
 * qué se corrigió ni comparar las huellas.
 *
 * ## Cómo se decide el estado de cada versión
 *
 * Se **deriva**, no se guarda:
 *
 * - *Rectificada* si existe una versión posterior que la supera y está firmada.
 *   Dicho de otro modo: ya no es la vigente, pero sigue siendo válida como
 *   registro de lo que se firmó aquel día.
 * - *Vigente · firmada* si tiene firmas y nadie la ha rectificado.
 * - *Pendiente de firmas* si está aprobada y aún no la ha firmado nadie.
 * - *Borrador* mientras se redacta.
 *
 * Derivarlo evita el fallo clásico de un campo de estado: que diga una cosa
 * mientras las firmas dicen otra.
 */
export function VersionsHistory({
  meetingId,
  versiones,
  firmasPorVersion,
  documentosPorVersion,
}: {
  meetingId: string;
  /** De la más reciente a la más antigua. */
  versiones: MinutesRecord[];
  firmasPorVersion: Map<string, Signature[]>;
  documentosPorVersion: Map<string, DocumentRecord[]>;
}) {
  if (versiones.length <= 1) return null;

  const estadoDe = (acta: MinutesRecord): Estado => {
    const firmas = firmasPorVersion.get(acta.id) ?? [];
    const rectificada = versiones.some(
      (otra) =>
        otra.supersedes_minutes_id === acta.id && (firmasPorVersion.get(otra.id) ?? []).length > 0,
    );
    if (rectificada) return "rectificada";
    if (firmas.length > 0) return "vigente_firmada";
    if (acta.status === "approved") return "pendiente_de_firmas";
    return "borrador";
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Historial de versiones</CardTitle>
        <CardDescription>
          {versiones.length} versiones de esta acta. Una rectificación no sustituye a la anterior:
          todas se conservan con sus firmas y sus documentos.
        </CardDescription>
      </CardHeader>

      <CardBody className="space-y-4">
        <Alert tone="info" title="Las firmas no se comparten entre versiones">
          Cada versión se firma por separado. Las firmas de una versión anterior{" "}
          <strong>no cuentan</strong> para la siguiente, incluso si son de las mismas personas: cada
          una suscribe el documento que leyó.
        </Alert>

        <ul className="space-y-4">
          {versiones.map((acta) => {
            const estado = estadoDe(acta);
            const etiqueta = ETIQUETA[estado];
            const firmas = firmasPorVersion.get(acta.id) ?? [];
            const documentos = documentosPorVersion.get(acta.id) ?? [];
            const definitivo = documentos.find((d) => d.kind === "final");
            const supera = acta.supersedes_minutes_id
              ? versiones.find((v) => v.id === acta.supersedes_minutes_id)
              : null;
            const superada = versiones.find((v) => v.supersedes_minutes_id === acta.id);

            return (
              <li key={acta.id} className="rounded-card border border-line px-4 py-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="flex flex-wrap items-center gap-2 text-sm font-medium text-ink">
                    Versión {acta.version}
                    <Badge tone={etiqueta.tono}>{etiqueta.texto}</Badge>
                    {/* Original o rectificatoria: se dice, no se deduce del número. */}
                    <Badge tone={acta.supersedes_minutes_id ? "review" : "neutral"}>
                      {acta.supersedes_minutes_id ? "Rectificatoria" : "Original"}
                    </Badge>
                  </p>
                  <p className="text-xs text-ink-muted">
                    {acta.approved_at ? `aprobada el ${formatDateTime(acta.approved_at)}` : "sin aprobar"}
                  </p>
                </div>

                <p className="mt-1 text-xs text-ink-muted">{etiquetaDeOrigen(acta.generator)}</p>

                {supera ? (
                  <p className="mt-2 text-sm text-ink">
                    Rectifica la versión {supera.version}, que se conserva firmada y archivada.
                  </p>
                ) : null}
                {superada ? (
                  <p className="mt-2 text-sm text-ink">
                    Rectificada por la versión {superada.version}. Sigue siendo válida como registro
                    de lo que se firmó.
                  </p>
                ) : null}

                {acta.rectification_reason ? (
                  <p className="mt-2 rounded-card bg-surface px-3 py-2 text-sm text-ink">
                    <span className="font-medium">Motivo: </span>
                    {acta.rectification_reason}
                  </p>
                ) : null}

                {/* El panel de firmas de **esta** versión, no de la reunión. */}
                <div className="mt-3">
                  <p className="text-xs font-medium text-ink-muted">
                    Firmas de esta versión ({firmas.length})
                  </p>
                  {firmas.length === 0 ? (
                    <p className="mt-1 text-sm text-ink-muted">Todavía ninguna.</p>
                  ) : (
                    <ul className="mt-1 space-y-1">
                      {firmas.map((firma) => (
                        <li key={firma.id} className="text-sm text-ink">
                          {firma.signer_name}
                          {firma.position_title ? ` · ${firma.position_title}` : ""}
                          <span className="text-ink-muted">
                            {" · "}
                            {formatDateTime(firma.signed_at)}
                            {/*
                              Quien no estuvo en la sesión y solo suscribe la
                              rectificación se distingue: el documento no puede
                              dar a entender que todos estuvieron allí.
                            */}
                            {firma.roster_id ? " · suscribe esta versión" : ""}
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                {definitivo ? (
                  <div className="mt-3 space-y-1">
                    <p className="text-xs font-medium text-ink-muted">Documento definitivo</p>
                    <p className="font-mono text-xs break-all text-ink-muted">
                      {definitivo.document_code} · SHA-256 {definitivo.sha256}
                    </p>
                    <ButtonLink
                      href={`/api/documents/download/${definitivo.id}`}
                      variant="secondary"
                      size="sm"
                      className="mt-1"
                    >
                      Descargar la versión {acta.version}
                    </ButtonLink>
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-ink-muted">
                    Sin PDF definitivo: se emite cuando la versión queda firmada.
                  </p>
                )}
              </li>
            );
          })}
        </ul>

        <p className="text-xs text-ink-muted">
          Las versiones y sus documentos no se pueden modificar ni borrar desde la aplicación. Puede
          comprobar la integridad de cualquier descarga contra el SHA-256 que figura aquí y en el{" "}
          <a className="underline" href={`/meetings/${meetingId}`}>
            historial de auditoría
          </a>
          .
        </p>
      </CardBody>
    </Card>
  );
}
