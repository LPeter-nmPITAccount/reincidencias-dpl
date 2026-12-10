// Valores PÚBLICOS (não são segredos): a segurança está na RLS do banco, não em esconder estas chaves.
// NUNCA colocar aqui: service_role, CRON_SECRET, token do bot ou qualquer outro segredo.
window.APP_CONFIG = {
  SUPABASE_URL: "https://aragfgbpoqwemqtebtve.supabase.co",
  SUPABASE_KEY: "sb_publishable_TKHPKIS9BnKSkpI816PJKQ_NyrQtnAK",
  // Chave do SITE do Cloudflare Turnstile (pública). Vazia = sem CAPTCHA. Só preencha DEPOIS de criar o widget no
  // Cloudflare, e ligue o CAPTCHA no Supabase (com a chave secreta) logo em seguida. Veja 05-docs/captcha-turnstile.md.
  TURNSTILE_SITE_KEY: "0x4AAAAAAGpyqJFc-13qRoDd",
};
