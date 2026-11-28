import { notFound } from "next/navigation";
import { requireSession } from "@/lib/session";
import { PasswordForm } from "./password-form";

export default async function PasswordPage() {
  const session = await requireSession();
  if (session.mode !== "supabase" || process.env.NEXT_PUBLIC_SUPABASE_URL !== "http://127.0.0.1:54321" ||
      process.env.NEXT_PUBLIC_APP_URL !== "http://127.0.0.1:3188") notFound();
  return <div className="mx-auto max-w-lg"><PasswordForm /></div>;
}
