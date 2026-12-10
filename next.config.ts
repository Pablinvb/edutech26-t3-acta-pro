import type { NextConfig } from "next";

/**
 * Encabezados de seguridad aplicados a toda la aplicación.
 * El proxy genera la política de contenido por petición.
 */
const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  // El micrófono es indispensable; el resto de capacidades queda bloqueado.
  { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(self), payment=()" },
  { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
];

const nextConfig: NextConfig = {
  // Orígenes permitidos para los recursos internos del servidor de desarrollo.
  // Sin esto, abrir la aplicación por 127.0.0.1 o por IP interna impide la hidratación.
  allowedDevOrigins: ["localhost", "127.0.0.1", "172.30.18.30"],
  // @react-pdf/renderer y googleapis no deben empaquetarse: se ejecutan en Node.
  serverExternalPackages: ["@react-pdf/renderer", "googleapis"],
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async rewrites() {
    const chatBackendUrl = process.env.CHAT_BACKEND_URL || "http://127.0.0.1:8081";
    const agendaBackendUrl =
      process.env.AGENDA_BACKEND_URL ||
      process.env.NEXT_PUBLIC_AGENDA_API_URL ||
      "https://upgraded-space-guacamole-77v6wj7qxppw3pqqv-3001.app.github.dev";
    return [
      {
        source: "/ws/:path*",
        destination: `${chatBackendUrl}/ws/:path*`,
      },
      {
        source: "/api/citas/:path*",
        destination: `${agendaBackendUrl}/api/citas/:path*`,
      },
      {
        source: "/api/citas",
        destination: `${agendaBackendUrl}/api/citas`,
      },
      {
        source: "/api/docentes",
        destination: `${agendaBackendUrl}/api/docentes`,
      },
      {
        source: "/api/horarios",
        destination: `${agendaBackendUrl}/api/horarios`,
      },
      {
        source: "/api/disponibilidad",
        destination: `${agendaBackendUrl}/api/disponibilidad`,
      },
    ];
  },
};

export default nextConfig;
