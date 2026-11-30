# Página de acompanhamento — Reincidências DPL

Site estático (HTML + CSS + JavaScript), sem etapa de build e sem bibliotecas externas.

## O que tem
- `index.html`, `styles.css`, `app.js`: a página (login e acompanhamento).
- `config.js`: URL do Supabase e chave **publicável**. São valores públicos; a segurança está na RLS do banco.
- `vercel.json`: cabeçalhos de segurança (CSP restritiva, sem frames, sem referrer).

## Publicar na Vercel
1. Subir esta pasta (`03-app-github-vercel`) para um repositório **privado** no GitHub.
2. Na Vercel: *Add New Project*, escolher o repositório. Framework: **Other**. Sem build command e sem output directory.
3. Conferir o endereço gerado (algo como `https://nome.vercel.app`).

## Nunca colocar aqui
`service_role`, `CRON_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, `.env`, arquivos `.xlsx` ou `.csv`.

## Acesso
Só entram contas criadas à mão no Supabase (Authentication → Users), com uma pessoa ativa ligada e papel com `ve_painel`.
O cadastro público deve ficar desligado.
