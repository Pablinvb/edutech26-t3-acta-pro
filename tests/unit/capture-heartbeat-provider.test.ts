import { beforeEach, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/error";
import { POST as heartbeat } from "@/app/api/capture/sessions/[id]/heartbeat/route";
import { GET, POST } from "@/app/api/capture/sessions/[id]/transcription/route";

const mocks = vi.hoisted(() => ({
  login: vi.fn(), load: vi.fn(), beat: vi.fn(), reserve: vi.fn(), submit: vi.fn(),
}));
vi.mock("@/lib/session", async (original) => ({
  ...await original<typeof import("@/lib/session")>(), requireApiSession: mocks.login,
}));
vi.mock("@/lib/capture/access", () => ({ cargarSesionDeDocente: mocks.load }));
vi.mock("@/lib/capture/repository", () => ({
  registrarLatido: mocks.beat, MINUTOS_SIN_LATIDO: 15, reservarProveedor: mocks.reserve,
}));
vi.mock("@/lib/capture/flow", () => ({
  prepararAudioPlaud: async () => "https://example.invalid/audio", pedirAPlaud: mocks.submit,
}));
const context = { params: Promise.resolve({ id: "captura-ficticia" }) };
const request = () => new Request("https://example.invalid", {
  method: "POST", body: JSON.stringify({ proveedor: "plaud" }),
});
beforeEach(() => {
  vi.resetAllMocks();
  mocks.login.mockResolvedValue({
    profile: { id: "docente" }, mode: "supabase", repository: { consumeRequest: async () => true },
  });
});
it("exige sesión, acceso institucional y titularidad antes del latido", async () => {
  mocks.login.mockRejectedValueOnce(new ApiError(401, "Sesión requerida"));
  expect((await heartbeat(request(), context)).status).toBe(401);
  expect(mocks.load).not.toHaveBeenCalled();
  mocks.load.mockRejectedValueOnce(new ApiError(404, "Otra institución"));
  expect((await heartbeat(request(), context)).status).toBe(404);
  mocks.load.mockResolvedValueOnce({ actor_id: "otra persona" });
  expect((await heartbeat(request(), context)).status).toBe(403);
  expect(mocks.beat).not.toHaveBeenCalled();
  mocks.load.mockResolvedValueOnce({ actor_id: "docente" });
  expect((await (await heartbeat(request(), context)).json()).siguienteEnSegundos).toBe(300);
  expect(mocks.beat).toHaveBeenCalledOnce();
});
it("una respuesta perdida queda en revisión y un segundo POST no contacta al proveedor", async () => {
  const sesion = { state: "transcribing", provider: null };
  const reservada = { ...sesion, provider: "plaud", provider_confirmed: false };
  mocks.load.mockResolvedValueOnce(sesion).mockResolvedValue(reservada);
  mocks.reserve.mockResolvedValue(reservada);
  mocks.submit.mockRejectedValue(new ApiError(504, "Respuesta perdida"));
  expect((await POST(request(), context)).status).toBe(504);
  expect((await (await GET(request(), context)).json()).estado).toBe("resultado_incierto");
  expect((await POST(request(), context)).status).toBe(409);
  expect(mocks.reserve).toHaveBeenCalledOnce();
  expect(mocks.submit).toHaveBeenCalledOnce();
});
