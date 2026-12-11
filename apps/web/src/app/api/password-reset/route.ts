import { createClient } from "@supabase/supabase-js";

// POST { email } from the sign-in page's "Forgot password?" form.
// Records an open reset request so admins see it. The reset email itself is sent
// by the browser (supabase.auth.resetPasswordForEmail). The answer is the same
// whether or not the email has an account, so the form can't be used to find out
// who has one.

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const body = (await request.json().catch(() => null)) as { email?: string } | null;
  const email = body?.email?.trim().toLowerCase();
  if (!email || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return Response.json({ error: "Enter a valid email" }, { status: 400 });
  if (!url || !serviceKey) return Response.json({ ok: true });

  const admin = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile } = await admin.from("profiles").select("id, active").eq("email", email).maybeSingle();
  if (profile?.active) {
    // the unique index allows one open request per person; a repeat is simply ignored
    const { error } = await admin.from("password_reset_requests").insert({ user_id: profile.id });
    if (error && error.code !== "23505") console.error("password reset request:", error.message);
  }
  return Response.json({ ok: true });
}
