# Teraminiapp

Mini-app Telegram indépendante de Terainterface. Le dépôt officiel est : https://github.com/Orphee241/teraminiapp

## Coolify

Créer une application depuis le dépôt GitHub `Orphee241/teraminiapp`, branche `main`, avec le **Dockerfile** du dépôt et le port `3000`. La mini-app est un serveur web Next.js : le health check doit viser `/` et non un worker Telegram.

Variables à configurer dans Coolify, sans les committer :

```text
INVOICE_API_URL=https://<adresse-privee-de-l-invoice-api>
INVOICE_API_KEY=<cle-interne-de-l-invoice-api>
INVOICE_OWNER_SIGNING_SECRET=<secret-HMAC-partage-entre-la-mini-app-et-l-API-invoice>
TERAMINI_ADMIN_SESSION_SECRET=<secret-de-session-administrateur-distinct-et-aleatoire-de-32-octets-minimum>
MICHELLE_API_URL=https://<url-publique-de-michelle-api>
MICHELLE_API_KEY=<cle-interne-de-michelle-api>
MICHELLE_TOOLS_SHARED_SECRET=<secret-HMAC-partage-avec-michelle-pour-les-outils>
TELEGRAM_BOT_TOKEN=<token-du-bot-utilise-pour-la-mini-app>
MINIAPP_DEV_MODE=false
MICHELLE_TURSO_DATABASE_URL=<base-Michelle>
MICHELLE_TURSO_AUTH_TOKEN=<token-base-Michelle>
GARAGE_ENDPOINT=<endpoint-S3-Garage>
GARAGE_ACCESS_KEY_ID=<clé-S3>
GARAGE_SECRET_ACCESS_KEY=<secret-S3>
GARAGE_BUCKET=terainterface
GARAGE_REGION=garage
TERAMINI_ADMIN_TELEGRAM_IDS=<identifiants-Telegram-admin-séparés-par-des-virgules>
```

`INVOICE_API_URL` et `INVOICE_API_KEY` sont nécessaires pour créer réellement les devis/factures. `INVOICE_OWNER_SIGNING_SECRET` doit être le même secret aléatoire (au moins 32 octets) dans cette application et l’Invoice API ; il signe chaque requête propriétaire avec expiration et nonce anti-rejeu. `TERAMINI_ADMIN_SESSION_SECRET` est un secret distinct, utilisé uniquement pour les cookies de session administrateur. Le token Telegram permet de vérifier `initData` côté serveur. Ne jamais exposer ces valeurs dans `NEXT_PUBLIC_*`.

- Prévoir une migration non destructive pour créer `miniapp_profiles` sur la base Michelle.
- Après déploiement, vérifier l’accès réel à `/adm` depuis Telegram avec l’identifiant administrateur autorisé.

Après configuration :

1. vérifier que le conteneur est `running:healthy` ;
2. ouvrir l’URL publique et vérifier la page d’accueil ;
3. vérifier que `POST /api/documents` refuse une requête sans authentification Telegram ;
4. seulement ensuite connecter le bouton Web App dans le bot.

## Local

```bash
npm install
npm run dev
npm run build
npm start
```

L’intégration de Michel avec Teraminiapp est documentée dans `docs/michelle-integration.md`. Elle utilise une passerelle serveur signée, un contexte utilisateur temporaire et des outils explicitement autorisés. Les opérations destructives et les paiements ne sont pas exposés tant que leurs confirmations, permissions et mécanismes d’idempotence ne sont pas implémentés.

Les conversations persistantes utilisent exclusivement la base Michelle (`MICHELLE_TURSO_DATABASE_URL` et `MICHELLE_TURSO_AUTH_TOKEN`, tables `miniapp_conversations` et `miniapp_messages`). Il n’y a volontairement aucun fallback vers `TURSO_DATABASE_URL`/`TURSO_AUTH_TOKEN`, afin d’éviter d’écrire dans une base métier Terainterface ou GASC3. Les médias passent par le serveur Next.js puis sont stockés dans le bucket Garage S3 `terainterface`; les clés ne sont jamais envoyées au navigateur. Les routes `/api/conversations`, `/api/media` et `/api/admin/conversations` exigent une authentification Telegram; l’espace administrateur exige en plus `TERAMINI_ADMIN_TELEGRAM_IDS`.
