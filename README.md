<p align="center">
  <img src="assets/logo-dpl.png" alt="DPL Construções" width="150">
</p>

<h1 align="center">Reincidências DPL</h1>

<p align="center">
  Painel de acompanhamento das ocorrências reincidentes e das respostas dos fiscais.<br>
  Site estático, sem build e sem bibliotecas externas. Fala direto com o Supabase.
</p>

---

## ✨ O que é

Todo dia o Único (painel da Equatorial) gera a lista de ocorrências ativas. Quando uma ocorrência **reincide** (R07, R30 ou R90 maior que zero), o sistema avisa o fiscal da equipe pelo Telegram, cobra o supervisor se ninguém responder e guarda cada resposta.

Esta página é a **vitrine e o painel de controle** desse fluxo:

- quem **acompanha** vê, em tempo real, o que foi respondido, o que está parado e com quem;
- o **administrador** também importa os arquivos e cuida de pessoas, chat IDs e equipes.

## 🖥️ Telas

| Tela | Endereço | Quem vê | Para que serve |
|---|---|---|---|
| **Acompanhamento** | `#/acompanhamento` | Todos com acesso ao painel | Situação de cada ocorrência, filtros, exportação |
| **Pessoas** | `#/pessoas` | Administrador | Fiscais, supervisores, coordenadores e gerentes; código do Telegram e login na página de cada um |
| **Equipes** | `#/equipes` | Administrador | Quem cuida de cada equipe; passar equipes de uma pessoa para outra |
| **Configurações** | `#/configuracoes` | Administrador | Regras do bot (janelas até escalonar, prazos de alteração e de evidência, retenção das fotos), aviso de pendências do fim do dia e a lista de motivos prontos da pendência |
| **Horários** | `#/horarios` | Administrador | Janelas de envio (horário, dias da semana, ativa), próximo envio, últimos envios e o **alerta diário** no Telegram |
| **Diagnóstico** | `#/diagnostico` | Administrador | Descobrir por que algo não envia, não chega ao Power BI ou não atualiza; **baixar o backup** (com senha opcional, AES-256) |
| **Importações** | `#/importacoes` | Administrador | Enviar o export do Único e o Total Consolidado; últimas importações |

Os horários de envio mudam aqui, **sem mexer em código**: o sistema confere a cada minuto.

O administrador navega por um **menu lateral** com três grupos: **Operação** (Acompanhamento), **Administração** (Pessoas, Equipes, Horários e Importações) e **Suporte** (Diagnóstico). Um botão no topo, ao lado do logo, **recolhe o menu** em tela larga (ficam só os ícones) e **abre a gaveta** no celular. Cada grupo pode ser **fechado** com um clique no título, e há um **campo de busca** (atalho: tecla `/`) que acha as telas por nome ou por palavra-chave. As escolhas ficam lembradas neste navegador. Quem não é administrador vê uma tela só, sem menu.

As telas têm endereço próprio: **F5 mantém a tela**, o botão voltar do navegador funciona e dá para mandar o link de uma tela específica.

## 🚦 Acompanhamento

- **Barra de situação:** régua proporcional com o total e a legenda por situação, em lâmpadas de sinalização (🔴 sem resposta, 🟡 aguardando, ⚪ sem envio, 🟠 com pendência, 🟢 resolvido, 🔵 improcedente). Clicar filtra.
- **Reincidências 7d / 30d / 90d** em etiquetas, com destaque no que é maior que zero.
- **Status no Único:** *Aguardando despacho* é o que explica as ocorrências ainda sem equipe.
- **Filtros:** busca (OE, município, conjunto, equipe), situação, fiscal, status e "incluir OEs que saíram do top".
- **Paginação** de 10, 20 ou 35 linhas, lembrada neste navegador.
- **Exportar CSV ou Excel** exatamente o que está filtrado na tela, não só a página atual.
- **Atualização automática** a cada minuto.
- **Tema** automático, claro ou escuro.

## 🧭 Como funciona

```mermaid
flowchart LR
    N["Navegador<br/>(esta página)"] -->|"login"| A["Supabase Auth"]
    N -->|"leitura: vw_painel_app<br/>(com RLS)"| R["Banco Postgres"]
    N -->|"importar e gerenciar<br/>(só administrador)"| F["Edge Functions"]
    F --> R
    T["Telegram"] -->|"cliques nos cards"| W["telegram-webhook"]
    W --> R
    C["pg_cron<br/>a cada minuto"] --> E["enviar-cards"]
    E --> T
    R --> B["Power BI"]
```

- **Leitura** passa pela view `vw_painel_app`, que roda com as permissões de quem está logado. Sem permissão, vêm zero linhas.
- **Escrita** nunca é direta nas tabelas: sempre por Edge Functions que conferem se a pessoa é administrador.
- Os **xlsx são lidos no próprio navegador** (leitor próprio, sem bibliotecas). Do Total Consolidado, **CPF, eletricistas, placas e contatos não saem do computador**: só o resumo por equipe é enviado.

## 🔒 Segurança

| O quê | Como |
|---|---|
| Política de conteúdo (CSP) | Só o próprio site e o projeto do Supabase; sem frames, sem scripts de terceiros |
| Dados na tela | Sempre como texto (`textContent`), nunca como HTML |
| Sessão | Guardada só na aba (`sessionStorage`); some ao fechar |
| Chaves | Só a chave **publicável** no `config.js`; `service_role` e segredos nunca aparecem aqui |
| Login | Mensagem única, sem dizer se o erro foi no e-mail ou na senha |
| Administração | As funções conferem o papel no servidor; esconder o botão é só conforto |
| Chat ID | A tela nunca recebe o número completo, só a situação e os 4 últimos dígitos |
| Cabeçalhos | HSTS, `nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: no-referrer` |

> [!IMPORTANT]
> A segurança de verdade está na **RLS do banco**, não em esconder a chave. Todas as tabelas têm RLS ligada.

## 📁 Arquivos

```
.
├── index.html            Estrutura das telas (login e painel)
├── vercel.json           Cabeçalhos de segurança
├── assets/
│   ├── logo-dpl.png      Logo com fundo transparente
│   └── favicon.png       Ícone da aba
├── css/
│   └── styles.css        Visual: temas claro/escuro, lâmpadas, tabelas
└── js/
    ├── config.js         URL do Supabase e chave publicável (valores públicos)
    ├── tema.js           Aplica o tema salvo antes de a página aparecer
    ├── lib/              Peças independentes, sem relação com as telas
    │   ├── xlsx.js         Leitor de .xlsx no navegador (zip + XML, sem bibliotecas)
    │   ├── estrutura.js    Monta a estrutura por equipe a partir do Total Consolidado
    │   └── export.js       Gera CSV e Excel no navegador
    ├── nucleo.js         Base comum: sessão, chamadas ao Supabase, formatação
    ├── login.js          Entrada, permissões e abertura do painel
    ├── menu.js           Menu lateral, abas e rotas
    ├── telas/            Um arquivo por tela
    │   ├── acompanhamento.js  (filtros, tabela, detalhes, exportação)
    │   ├── importacoes.js     (arquivo do Único e Total Consolidado)
    │   ├── respostas.js
    │   ├── pessoas.js
    │   ├── equipes.js
    │   ├── configuracoes.js
    │   ├── horarios.js
    │   └── diagnostico.js
    └── app.js            Início: tema e partida (carrega por último)
```

## 🚀 Publicar na Vercel

1. Suba esta pasta para um repositório **privado** no GitHub.
2. Na Vercel: **Add New → Project** e escolha o repositório.
3. **Framework Preset:** `Other`. **Sem** build command, output directory ou install command.
4. **Deploy**. Cada `git push` publica de novo sozinho.

> [!NOTE]
> Depois de publicar, atualize com **Ctrl+F5** para o navegador não usar a versão antiga em cache.

## ⚙️ O que o Supabase precisa ter

Antes de a página funcionar de ponta a ponta:

- **Banco:** migrações `001` a `020` aplicadas (ficam no repositório principal do projeto).
- **Authentication:** login por e-mail **ligado** e **cadastro público desligado**. Usuários criados à mão, e cada um ligado a uma pessoa ativa em `pessoas`.
- **Edge Functions no ar:** `importar-ocorrencias`, `importar-estrutura`, `gerenciar-estrutura`, `diagnostico` e `backup`.
- **Segredo `ALLOWED_ORIGIN`** com o endereço exato da página (`https://seu-site.vercel.app`, sem barra no fim). Sem ele o navegador bloqueia os envios.

## 💻 Rodar no seu computador

```powershell
cd 03-app-github-vercel
python -m http.server 8000
```

Abra `http://localhost:8000`. Para o login funcionar localmente, o endereço `http://localhost:8000` precisa estar em `ALLOWED_ORIGIN` (ou use temporariamente o endereço da Vercel).

## 🩺 Quando algo dá errado

| O que aparece | Causa provável |
|---|---|
| "E-mail ou senha incorretos" mesmo certos | Login por e-mail desligado no Supabase, ou usuário sem confirmação |
| "Sem permissão" | A conta existe, mas não tem pessoa ativa com papel que veja o painel |
| "Não foi possível falar com o servidor" | `ALLOWED_ORIGIN` errado, ou função não publicada, ou a lista de cabeçalhos permitidos sem `apikey` |
| Aba Pessoas ou Equipes não carrega | Função `gerenciar-estrutura` fora do ar, ou migração `017` não aplicada |
| O backup não baixa | Função `backup` não publicada no Supabase |
| Aba Diagnóstico não carrega | Função `diagnostico` não publicada, ou migração `023` não aplicada |
| Aba Horários não carrega | Migração `020` não aplicada, ou a função `gerenciar-estrutura` sem a versão com os horários |
| Painel vazio | Ainda não houve importação, ou a conta não tem `ve_painel` |
| Layout ou ícone antigos | Cache do navegador: **Ctrl+F5** |

## 🚫 Nunca colocar neste repositório

`service_role`, `CRON_SECRET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_WEBHOOK_SECRET`, senhas, arquivos `.env`, `.xlsx` ou `.csv` com dados reais.

---

<p align="center"><sub>Uso interno · DPL Construções</sub></p>
