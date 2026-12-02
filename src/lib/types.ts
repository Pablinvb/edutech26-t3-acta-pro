import type { Minutes } from "@/lib/schemas/minutes";

export type UserRole = "teacher" | "admin";

export type MeetingStatus =
  | "scheduled"
  | "ready"
  | "recording"
  | "processing"
  | "draft"
  | "rectifying"
  | "approved"
  | "signed"
  | "sent";

export type MeetingSource = "manual" | "mock_runachay" | "google_calendar";

export type ParticipantType = "teacher" | "representative" | "student" | "other";

export type ConsentStatus = "pending" | "granted" | "declined";

export type MinutesStatus = "draft" | "approved";

export type SpeakerLabel = string;

export interface Institution {
  handwriting_authorized?: boolean;
  id: string;
  name: string;
  address: string | null;
  created_at: string;
}

export interface Profile {
  id: string;
  full_name: string;
  email: string;
  role: UserRole;
  institution_id: string;
  created_at: string;
}

export interface Student {
  id: string;
  institution_id: string;
  external_id: string | null;
  full_name: string;
  grade: string | null;
  section: string | null;
  active: boolean;
}

export interface Representative {
  id: string;
  full_name: string;
  email: string | null;
  phone: string | null;
}

export interface StudentRepresentative {
  student_id: string;
  representative_id: string;
  relationship: string | null;
}

export interface Meeting {
  id: string;
  institution_id: string;
  teacher_id: string;
  meeting_kind?: "family" | "institutional";
  venue?: string | null;
  agenda?: string | null;
  /**
   * Si el orden del día original se trasladó al expediente restringido.
   *
   * Cuando es cierto, `agenda` contiene la descripción general que circula y
   * el texto completo solo se alcanza por la función autorizada, que audita
   * cada consulta.
   */
  agenda_restricted?: boolean | null;
  student_id: string | null;
  title: string;
  reason: string | null;
  scheduled_at: string | null;
  started_at: string | null;
  ended_at: string | null;
  status: MeetingStatus;
  source: MeetingSource;
  google_event_id: string | null;
  created_at: string;
}

export interface MeetingParticipant {
  position_title?: string | null;
  department?: string | null;
  chair?: boolean;
  secretary?: boolean;
  required_signer?: boolean;
  id: string;
  meeting_id: string;
  participant_type: ParticipantType;
  participant_ref_id: string | null;
  display_name: string;
  speaker_label: SpeakerLabel | null;
  consent_status: ConsentStatus;
  consent_at: string | null;
  consent_text_version: string | null;
}

export interface TranscriptSegment {
  id: string;
  meeting_id: string;
  speaker_label: SpeakerLabel;
  start_seconds: number;
  end_seconds: number;
  text: string;
  confidence: number | null;
  is_final: boolean;
  created_at: string;
}

/**
 * De dónde salió el texto de un acta.
 *
 * No es una etiqueta decorativa: un acta redactada a mano presentada como
 * generada por IA, o al revés, falsea quién responde de su contenido.
 *
 * - `anthropic` y `demo` son el camino de siempre, desde la transcripción.
 * - `resumen_plaud` cuando se elabora a partir del resumen del dispositivo,
 *   que es lo que salva una reunión cuya diarización no sirve para atribuir.
 * - `redaccion_humana` cuando la escribe la persona responsable.
 */
export type MinutesGenerator = "anthropic" | "demo" | "resumen_plaud" | "redaccion_humana";

/** De dónde salió el texto, con el detalle que el PDF no necesita ver. */
export type MinutesSourceKind = "transcripcion_ia" | "resumen_plaud" | "redaccion_humana";

/**
 * Procedencia del texto de un acta y su vínculo con la evidencia.
 *
 * Vive aparte del acta porque `source_text` —el resumen pegado— puede
 * contener los mismos datos sensibles que el acta depura, y así tiene su propia
 * política de acceso.
 */
export interface MinutesProvenance {
  minutes_id: string;
  source_kind: MinutesSourceKind;
  source_capture_session_id: string | null;
  source_plaud_file_id: string | null;
  /** Huella del audio tal como se guardó: ata el acta a su evidencia. */
  source_audio_sha256: string | null;
  source_text: string | null;
  source_text_sha256: string | null;
  authored_by: string;
  authored_at: string;
  reviewed_by: string | null;
  reviewed_at: string | null;
  created_at: string;
}

export interface MinutesRecord {
  id: string;
  meeting_id: string;
  version: number;
  status: MinutesStatus;
  content: Minutes;
  /** Ediciones humanas aplicadas sobre el borrador de la IA. */
  edited_content: Minutes | null;
  /** Índices de language_flags aceptados por el docente. */
  accepted_language_flags: number[];
  generated_at: string;
  approved_at: string | null;
  generator: MinutesGenerator;
  model: string | null;
  /**
   * La versión del acta que esta rectifica, cuando lo es.
   *
   * Nulo en un acta ordinaria. Cuando no lo es, el acta anterior **sigue
   * existiendo, firmada y sellada**: una rectificación no sustituye lo que se
   * firmó, se pone al lado y dice por qué.
   */
  supersedes_minutes_id?: string | null;
  /** Por qué se rectificó. Obligatorio cuando hay rectificación. */
  rectification_reason?: string | null;
  /** Quién abrió la rectificación. */
  rectified_by?: string | null;
  rectified_at?: string | null;
}

export interface Signature {
  participant_id?: string;
  position_title?: string | null;
  id: string;
  minutes_id: string;
  signer_name: string;
  signer_role: ParticipantType;
  /** Data URL PNG de la firma manuscrita digitalizada. */
  signature_path: string;
  signed_at: string;
  acceptance_text_version: string;
  /**
   * Sesión verificada que capturó la firma, de `auth.uid()`.
   *
   * No es necesariamente quien firma: en una reunión presencial, la firma del
   * representante se dibuja en el dispositivo de la docente. Lo que este campo
   * registra es quién operaba la sesión, que es un dato distinto y que antes se
   * perdía. Las firmas anteriores a la migración `20261127040000` lo tienen a
   * `null`, y eso es correcto: no se sabe.
   */
  signed_by: string | null;
  /** Cómo se verificó a quien firma. */
  verification_method: SignatureVerificationMethod;
  /**
   * Fila del listado versionado a la que corresponde la firma, cuando el acta
   * es una rectificación.
   *
   * Nulo en todas las firmas anteriores, que cuelgan de `meeting_participants`.
   * Es lo que permite que una versión rectificada tenga firmantes que no
   * estuvieron en la sesión **sin tocar el listado de la reunión**, que registra
   * un hecho y no se reescribe.
   */
  roster_id?: string | null;
}

/**
 * Una persona en el listado de firmantes de **una versión** del acta.
 *
 * No sustituye a `MeetingParticipant`: aquel registra quién estuvo en la
 * reunión, esto registra quién suscribe esta versión del documento. En un acta
 * rectificada las dos listas difieren, y confundirlas haría que el PDF diera a
 * entender que alguien estuvo en una sesión a la que no asistió.
 */
export interface MinutesRosterEntry {
  id: string;
  minutes_id: string;
  /** Nulo cuando la persona no estuvo en la sesión y solo suscribe la rectificación. */
  source_participant_id: string | null;
  display_name: string;
  participant_type: ParticipantType;
  position_title: string | null;
  department: string | null;
  chair: boolean;
  secretary: boolean;
  required_signer: boolean;
  created_at: string;
}

/** Cómo llegó una persona a firmar esta versión del acta. */
export type SignerAttendance = "presente_en_la_sesion" | "suscribe_la_rectificacion";

/**
 * Formas de verificar a quien firma, de menos a más fuerte.
 *
 * Que el acta pueda declarar **cuál** se usó es más útil para una institución
 * que fingir que todas las firmas se verificaron igual.
 */
export type SignatureVerificationMethod =
  | "manuscrita_declarada"
  | "no_registrado"
  | "docente_reautenticado"
  /** Capturada con la docente presente, sin verificar la identidad de quien firma. */
  | "presencial_atestiguada"
  /** La firma del personal docente, atada a su cuenta autenticada. */
  | "sesion_verificada"
  /** Verificada con un código de un solo uso. Reservado: todavía sin implementar. */
  | "codigo_correo";

export type DocumentKind = "preview" | "final";

export interface DocumentRecord {
  id: string;
  minutes_id: string;
  meeting_id: string;
  storage_path: string;
  sha256: string;
  document_code: string;
  version: number;
  /**
   * Huella de los datos que produjeron el PDF. No es el hash del archivo: los
   * bytes cambian en cada generacion porque el documento incrusta la fecha.
   * Null en los documentos anteriores a la idempotencia.
   */
  generation_fingerprint: string | null;
  /** `preview` sale de un borrador y lleva la banda BORRADOR. */
  kind: DocumentKind;
  sent_at: string | null;
  provider_message_id: string | null;
  created_at: string;
}

export type CommitmentStatus = "pending" | "in_progress" | "completed";

/**
 * Acuerdo o compromiso extraído de un acta aprobada, con su estado de avance.
 * Se crea al aprobar el acta y solo la persona docente cambia su estado: el
 * sistema no marca nada como cumplido por su cuenta.
 */
export interface CommitmentTracking {
  id: string;
  institution_id: string;
  meeting_id: string;
  minutes_id: string;
  kind: "agreement" | "commitment";
  item_index: number;
  description: string;
  responsible: string | null;
  due_date: string | null;
  status: CommitmentStatus;
  completed_at: string | null;
  updated_at: string;
  created_at: string;
}

export interface CommitmentWithContext {
  commitment: CommitmentTracking;
  meeting: Meeting;
  student: Student | null;
}

export type AuditAction =
  | "meeting.created"
  | "representative.registered"
  | "representative.rectified"
  | "student.identity_corrected"
  | "meeting.participants_confirmed"
  | "consent.recorded"
  | "recording.started"
  | "recording.stopped"
  | "transcription.saved"
  | "transcription.recovered"
  | "speakers.mapped"
  | "minutes.generated"
  | "minutes.edited"
  | "minutes.approved"
  | "minutes.reopened"
  // Un acta que no nace del generador: desde el resumen del dispositivo o
  // redactada por la persona responsable. Se audita aparte de
  // `minutes.generated` precisamente para que el expediente no confunda
  // quién escribió el texto.
  | "minutes.created_from_source"
  | "minutes.rectification_created"
  | "minutes.rectification_participant_added"
  | "minutes.rectification_cancelled"
  | "minutes.rectification_signed"
  // Traslado y consulta de una agenda con datos identificables.
  | "meeting.agenda_restricted"
  | "meeting.agenda_restricted_read"
  | "commitment.status_changed"
  | "minutes.signed"
  | "document.generated"
  | "document.downloaded"
  | "document.sent"
  | "google.synced"
  // Captura con dispositivo externo. Son acciones de personas, no eventos
  // del aparato: esos viven en `capture_events`, que es de solo anadir.
  | "plaud.cloud.imported"
  // Contenido que PLAUD ya tenía hecho: su resumen y su transcripción
  // diarizada. Las lecturas se auditan aparte porque el texto contiene datos
  // de salud de menores.
  | "plaud.notes_imported"
  | "plaud.summary_read"
  | "plaud.transcript_read"
  | "plaud.outline_read"
  | "plaud.speaker_assigned"
  | "capture.opened"
  | "capture.cancelled"
  | "capture.transcribed"
  | "capture.recovered"
  // Catalogo de grabaciones de PLAUD. El audio y los titulos no entran en
  // los metadatos: el nombre de una grabacion puede llevar el de un estudiante.
  | "plaud.catalogue.synced"
  | "plaud.import.requested";

export interface AuditLog {
  id: string;
  institution_id: string;
  actor_id: string | null;
  meeting_id: string | null;
  action: AuditAction;
  metadata_json: Record<string, unknown>;
  created_at: string;
}

/** Vista compuesta usada por la interfaz para no encadenar consultas. */
export interface MeetingDetail {
  meeting: Meeting;
  student: Student | null;
  teacher: Profile;
  representatives: Representative[];
  participants: MeetingParticipant[];
  institution: Institution;
}
