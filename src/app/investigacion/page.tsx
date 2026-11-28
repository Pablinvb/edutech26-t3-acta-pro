import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Investigación y flujos AS-IS / TO-BE",
  description:
    "Investigación documental y rediseño del proceso de reuniones escolares: de la gestión tradicional a Acta Pro, con fuentes y límites de validación.",
};

type Paso = { momento: string; titulo: string; descripcion: string };

const asIs: Paso[] = [
  { momento: "Antes", titulo: "La familia solicita una reunión", descripcion: "Los mensajes van y vienen hasta acordar una hora compatible con la atención docente." },
  { momento: "Antes", titulo: "Confirmación manual", descripcion: "El docente comprueba su disponibilidad y comunica los detalles." },
  { momento: "Durante", titulo: "Escuchar mientras se escribe", descripcion: "La atención se reparte entre el diálogo, la escucha y el llenado del acta." },
  { momento: "Después", titulo: "Redactar, firmar y archivar", descripcion: "Se completan los acuerdos, responsables y firmas en el documento." },
  { momento: "Seguimiento", titulo: "Consultar pendientes", descripcion: "Se revisa manualmente si se cumplieron los compromisos." },
];

const toBe: Paso[] = [
  { momento: "Antes · previsto", titulo: "Agendamiento por chatbot", descripcion: "WhatsApp, Telegram o chat web consultarán franjas disponibles y permitirán confirmar la cita." },
  { momento: "Antes · MVP", titulo: "Google Calendar → Acta Pro", descripcion: "Una cita del calendario puede seleccionarse e importarse a la aplicación." },
  { momento: "Durante · MVP", titulo: "Consentimiento y transcripción", descripcion: "Solo si todas las personas participantes autorizan grabar, se activa el micrófono." },
  { momento: "Después · MVP", titulo: "Borrador revisado por el docente", descripcion: "La IA ayuda a estructurar el acta. El docente contrasta, corrige y aprueba." },
  { momento: "Seguimiento · MVP", titulo: "Firma, PDF y compromisos", descripcion: "Registro trazable del documento y tablero de responsables, fechas y avances." },
];

const fuentes = [
  {
    sigla: "OCDE · 2025",
    titulo: "TALIS 2024: bienestar y trabajo docente",
    detalle: "La carga administrativa y las comunicaciones con familias son demandas relevantes para el bienestar docente.",
    href: "https://www.oecd.org/en/publications/results-from-talis-2024_90df6235-en/full-report/thriving-in-teaching_340c1305.html",
  },
  {
    sigla: "UNESCO · 2023",
    titulo: "Orientaciones sobre IA en educación",
    detalle: "Privacidad, evaluación de herramientas y supervisión humana en las decisiones educativas.",
    href: "https://www.unesco.org/en/articles/guidance-generative-ai-education-and-research",
  },
  {
    sigla: "NIST · 2024",
    titulo: "Perfil de riesgos de la IA generativa",
    detalle: "Marco para gestionar riesgos de los sistemas que generan contenido.",
    href: "https://www.nist.gov/publications/artificial-intelligence-risk-management-framework-generative-artificial-intelligence",
  },
  {
    sigla: "SPDP · Ecuador",
    titulo: "Consentimiento y protección de datos",
    detalle: "Base jurídica, finalidades y condiciones de tratamiento de información personal.",
    href: "https://www.spdp.gob.ec/docs/proteccion-de-datos-personales/general/consentimiento/",
  },
];

function Flujo({ pasos, variante }: { pasos: Paso[]; variante: "antes" | "despues" }) {
  return (
    <ol className="relative space-y-3">
      {pasos.map((paso, indice) => (
        <li key={paso.titulo} className="relative flex items-stretch gap-3">
          <div className="flex w-9 shrink-0 flex-col items-center">
            <span className={`flex h-9 w-9 items-center justify-center rounded-xl border text-sm font-bold ${variante === "antes" ? "border-line-strong bg-surface-raised text-ink-muted" : "border-brand-500/50 bg-brand-soft text-brand-300"}`}>
              {indice + 1}
            </span>
            {indice < pasos.length - 1 && <span aria-hidden="true" className="my-1 h-full min-h-6 w-px bg-line-strong" />}
          </div>
          <div className="min-w-0 flex-1 rounded-xl border border-line bg-surface/80 p-4">
            <p className="mb-1 text-xs font-semibold uppercase tracking-wider text-ink-subtle">{paso.momento}</p>
            <h3 className="mb-1 text-base font-semibold text-ink">{paso.titulo}</h3>
            <p className="text-sm leading-relaxed text-ink-muted">{paso.descripcion}</p>
          </div>
        </li>
      ))}
    </ol>
  );
}

export default function InvestigacionPage() {
  return (
    <main className="mx-auto w-full max-w-7xl px-5 pb-20 pt-8 sm:px-8 sm:pt-12">
      <header className="mb-12 flex flex-wrap items-center justify-between gap-5 border-b border-line pb-6">
        <Link href="/" className="inline-flex items-center gap-3 font-bold tracking-wide text-ink" aria-label="Acta Pro, página principal">
          <span aria-hidden="true" className="rounded-xl bg-brand-500 px-3 py-2 text-xl text-white">A</span>
          <span className="text-lg">ACTA <span className="text-brand-300">PRO</span></span>
        </Link>
        <nav aria-label="Navegación de investigación" className="flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink-muted">
          <a className="hover:text-brand-300" href="#investigacion">Investigación</a>
          <a className="hover:text-brand-300" href="#publico-objetivo">Público objetivo</a>
          <a className="hover:text-brand-300" href="#flujos">Flujos</a>
          <a className="hover:text-brand-300" href="#validacion">Validación</a>
          <a className="hover:text-brand-300" href="#fuentes">Fuentes</a>
        </nav>
      </header>

      <section id="investigacion" className="mb-14 max-w-5xl scroll-mt-8">
        <p className="mb-3 text-xs font-semibold uppercase tracking-[0.24em] text-azure-300">Investigación aplicada · 28 nov. 2026</p>
        <h1 className="max-w-4xl text-4xl font-bold leading-tight tracking-tight text-ink sm:text-5xl">
          De la carga administrativa a una <span className="brand-gradient-text">reunión trazable</span>
        </h1>
        <p className="mt-6 max-w-3xl text-lg leading-relaxed text-ink-muted">
          Estudiamos cómo se organiza, documenta y da seguimiento a una reunión escolar.
          El objetivo de Acta Pro es simplificar ese trabajo sin sustituir el criterio profesional del docente.
        </p>
        <div className="mt-7 flex flex-wrap gap-3">
          <a href="#flujos" className="rounded-xl bg-brand-500 px-5 py-3 text-sm font-semibold text-white transition-colors hover:bg-brand-600">Comparar AS-IS y TO-BE</a>
          <a href="https://github.com/Pablinvb/edutech26-t3-acta-pro/blob/main/docs/INVESTIGACION.md" className="rounded-xl border border-line-strong px-5 py-3 text-sm font-semibold text-ink transition-colors hover:bg-surface-raised">Investigación y metodología completas ↗</a>
        </div>
      </section>

      <section aria-label="Hallazgos principales" className="mb-14 grid gap-4 md:grid-cols-3">
        <article className="rounded-2xl border border-line bg-surface p-6">
          <p className="mb-2 text-xs font-bold uppercase tracking-widest text-azure-300">Necesidad</p>
          <h2 className="mb-2 text-xl font-bold">Menos trabajo repetitivo</h2>
          <p className="text-sm leading-6 text-ink-muted">La investigación TALIS vincula las tareas administrativas con el bienestar docente. No ofrece una medición específica de Acta Pro.</p>
        </article>
        <article className="rounded-2xl border border-line bg-surface p-6">
          <p className="mb-2 text-xs font-bold uppercase tracking-widest text-azure-300">Principio</p>
          <h2 className="mb-2 text-xl font-bold">El docente mantiene el control</h2>
          <p className="text-sm leading-6 text-ink-muted">La IA propone un borrador. La decisión de corregir y aprobar sigue siendo humana.</p>
        </article>
        <article className="rounded-2xl border border-line bg-surface p-6">
          <p className="mb-2 text-xs font-bold uppercase tracking-widest text-azure-300">Condición</p>
          <h2 className="mb-2 text-xl font-bold">Privacidad desde el inicio</h2>
          <p className="text-sm leading-6 text-ink-muted">La grabación exige autorización y el tratamiento de datos requiere revisión institucional y jurídica.</p>
        </article>
      </section>

      <section id="publico-objetivo" className="mb-16 scroll-mt-8">
        <p className="text-xs font-semibold uppercase tracking-widest text-azure-300">Diseño centrado en las personas</p>
        <h2 className="mt-2 text-3xl font-bold text-ink">¿Para quién es Acta Pro?</h2>
        <p className="mt-3 max-w-3xl leading-7 text-ink-muted">Nuestro público principal son docentes y tutores de instituciones escolares, inicialmente con enfoque en Ecuador, que gestionan reuniones de seguimiento académico y convivencial con familias.</p>
        <div className="mt-6 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[
            ["Usuario principal", "Docentes y tutores", "Agendar reuniones, concentrarse en el diálogo, revisar actas y dar seguimiento a compromisos."],
            ["Usuario complementario", "Padres y representantes", "Solicitar citas mediante los canales previstos, participar en reuniones y conocer los acuerdos."],
            ["Decisores institucionales", "Directivos y coordinadores", "Necesitan procesos organizados y evidencia trazable con permisos adecuados. No se afirma que exista un panel específico en el MVP."],
            ["Cliente objetivo", "Instituciones educativas", "Potenciales contratantes de la suscripción para estandarizar la gestión documental."],
            ["Beneficiario indirecto", "Estudiantes", "Reciben acompañamiento y seguimiento de acuerdos; no utilizan directamente el MVP."],
          ].map(([rol, nombre, necesidad]) => (
            <article key={nombre} className="rounded-2xl border border-line bg-surface p-6">
              <p className="text-xs font-semibold uppercase tracking-wider text-azure-300">{rol}</p>
              <h3 className="mt-2 text-xl font-bold text-ink">{nombre}</h3>
              <p className="mt-3 text-sm leading-6 text-ink-muted">{necesidad}</p>
            </article>
          ))}
        </div>
        <p className="mt-5 text-sm leading-6 text-ink-muted"><strong className="text-ink">Segmento inicial propuesto:</strong> centros escolares con reuniones periódicas y documentación manual o dispersa. Esta segmentación debe validarse mediante entrevistas y pilotos; no representa resultados de una encuesta ya realizada.</p>
      </section>

      <section id="flujos" className="mb-16 scroll-mt-8">
        <div className="mb-7 max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-azure-300">Rediseño del proceso</p>
          <h2 className="mt-2 text-3xl font-bold text-ink">AS-IS frente a TO-BE</h2>
          <p className="mt-3 text-ink-muted">El AS-IS describe el procedimiento tradicional analizado. El TO-BE es el proceso objetivo: algunas etapas están en el MVP y otras requieren integración y validación.</p>
        </div>
        <div className="grid gap-6 lg:grid-cols-2">
          <article className="rounded-2xl border border-line-strong bg-canvas/65 p-5 sm:p-7">
            <div className="mb-6 border-b border-line pb-5">
              <p className="text-xs font-semibold uppercase tracking-widest text-ink-subtle">Proceso actual</p>
              <h3 className="mt-1 text-2xl font-bold text-ink">AS-IS · Gestión manual</h3>
              <p className="mt-2 text-sm text-ink-muted">Mensajes, notas, actas y seguimiento realizados principalmente de forma manual.</p>
            </div>
            <Flujo pasos={asIs} variante="antes" />
          </article>
          <article className="rounded-2xl border border-brand-500/40 bg-brand-soft/30 p-5 sm:p-7">
            <div className="mb-6 border-b border-brand-500/25 pb-5">
              <p className="text-xs font-semibold uppercase tracking-widest text-azure-300">Proceso esperado</p>
              <h3 className="mt-1 text-2xl font-bold text-ink">TO-BE · Acta Pro</h3>
              <p className="mt-2 text-sm text-ink-muted">Agendamiento asistido, registro consentido, borrador revisado y compromisos trazables.</p>
            </div>
            <Flujo pasos={toBe} variante="despues" />
          </article>
        </div>
        <p className="mt-4 text-sm text-ink-muted"><strong className="text-ink">Importante:</strong> los tres canales de chatbot y su confirmación automática de citas están previstos; no se presentan como flujo completo ya validado.</p>
      </section>

      <section id="validacion" className="mb-16 scroll-mt-8 rounded-2xl border border-line bg-surface p-6 sm:p-8">
        <div className="grid gap-8 lg:grid-cols-[1.1fr_1fr]">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-widest text-azure-300">Primera simulación · SIM-001</p>
            <h2 className="text-2xl font-bold">Validación con un mismo escenario</h2>
            <p className="mt-4 leading-7 text-ink-muted">El 28 de noviembre de 2026 se documentó una reunión simulada de seguimiento académico en Ciencias Naturales. Se completó un acta manual de dos páginas con tres compromisos. Falta procesar el equivalente digital y cotejar los resultados.</p>
            <a className="mt-4 inline-block text-sm font-semibold text-brand-300 underline underline-offset-4" href="https://github.com/Pablinvb/edutech26-t3-acta-pro/blob/main/README.md#evidencias-de-validaci%C3%B3n-funcional">Consultar evidencia y estado de la prueba ↗</a>
          </div>
          <div className="rounded-xl border border-line-strong bg-surface-inset p-6">
            <h3 className="mb-4 font-semibold text-ink">Indicadores por medir</h3>
            <ul className="space-y-3 text-sm leading-6 text-ink-muted">
              <li>✓ Tiempo desde la solicitud hasta la cita confirmada</li>
              <li>✓ Tiempo de elaboración y revisión del acta</li>
              <li>✓ Exactitud de acuerdos, responsables y fechas</li>
              <li>✓ Correcciones necesarias y seguimiento posterior</li>
            </ul>
            <p className="mt-5 border-t border-line pt-4 text-sm text-review-400">La meta de 30 a 5 minutos por acta es una hipótesis pendiente de medición, no un ahorro demostrado.</p>
          </div>
        </div>
      </section>

      <section id="fuentes" className="scroll-mt-8">
        <p className="text-xs font-semibold uppercase tracking-widest text-azure-300">Fuentes verificables</p>
        <h2 className="mt-2 text-3xl font-bold">Bases de la investigación</h2>
        <div className="mt-6 grid gap-4 md:grid-cols-2">
          {fuentes.map((fuente) => (
            <a key={fuente.titulo} href={fuente.href} target="_blank" rel="noopener noreferrer" className="rounded-xl border border-line bg-surface p-5 transition-colors hover:border-brand-400">
              <p className="mb-2 text-xs font-bold uppercase tracking-wider text-azure-300">{fuente.sigla}</p>
              <h3 className="font-semibold text-ink">{fuente.titulo} ↗</h3>
              <p className="mt-2 text-sm leading-6 text-ink-muted">{fuente.detalle}</p>
            </a>
          ))}
        </div>
      </section>
      <footer className="mt-16 border-t border-line pt-6 text-sm leading-6 text-ink-subtle">
        Acta Pro · Investigación documental y diseño de procesos · Sin datos personales reales. La evidencia del piloto y el cumplimiento jurídico permanecen sujetos a validación.
      </footer>
    </main>
  );
}
