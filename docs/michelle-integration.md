# Intégration de Michel avec Teraminiapp

## Objectif

Michel peut demander à Teraminiapp d’exécuter des actions au nom de l’utilisateur connecté, sans accéder directement à la base de données ni contourner les modules métier.

## Architecture

1. L’utilisateur envoie une demande à Michel depuis la mini-app.
2. Teraminiapp authentifie l’utilisateur avec les données signées Telegram.
3. Teraminiapp transmet à Michel les capacités disponibles et un contexte utilisateur temporaire signé.
4. Michel appelle `/api/michelle/tools` avec une requête signée HMAC-SHA256.
5. La passerelle vérifie la signature, la fraîcheur, l’identifiant unique de requête et le contexte utilisateur.
6. Le module `michelle-tools` appelle uniquement les repositories des modules métier.

Michel ne reçoit jamais les secrets de Teraminiapp et ne reçoit pas d’accès direct à Turso, S3 ou aux repositories.

## Configuration

Configurer côté serveur, sans exposer ces valeurs au navigateur :

```text
MICHELLE_API_URL=https://...
MICHELLE_API_KEY=...
MICHELLE_TOOLS_SHARED_SECRET=...
```

`MICHELLE_TOOLS_SHARED_SECRET` doit être identique dans Teraminiapp et dans Michel API. Il doit être long, aléatoire et conservé uniquement dans les variables secrètes du déploiement.

## Signature des appels d’outils

Michel appelle la passerelle avec :

- `X-Michelle-Timestamp` : timestamp Unix en secondes ;
- `X-Michelle-Signature` : `sha256=` suivi de la signature HMAC-SHA256 ;
- corps brut JSON inchangé après signature.

La signature est calculée sur :

```text
HMAC_SHA256(MICHELLE_TOOLS_SHARED_SECRET, "timestamp.corps_json_brut")
```

Les requêtes datant de plus de cinq minutes sont refusées. Un même `requestId` ne peut être exécuté qu’une seule fois pendant la fenêtre anti-rejeu.

## Outils actuellement disponibles

- `documents.create` : créer un devis ou une facture après confirmation explicite, validation du quota et contrôle du propriétaire ;
- `documents.prepare` : préparer et valider un devis ou une facture avant confirmation ;
- `documents.list` : lister les devis et factures de l’utilisateur ;
- `documents.get` : lire un devis ou une facture de l’utilisateur ;
- `teradoc.list_cv` : lister les CV de l’utilisateur ;
- `teradoc.get_cv` : lire un CV appartenant à l’utilisateur ;
- `teradoc.create_cv_draft` : créer un brouillon validé par le schéma TeraDoc ;
- `teradoc.update_cv_draft` : modifier un brouillon appartenant à l’utilisateur.

Les propriétaires réels sont dérivés du contexte utilisateur signé par Teraminiapp. Un identifiant de propriétaire fourni librement par Michel n’est pas utilisé.

La passerelle expose aussi `profile.get` et `profile.update` pour consulter et modifier les champs de profil autorisés, avec validation côté serveur.

La création confirmée (`documents.create`) applique maintenant la validation, la confirmation explicite, la séparation membres internes/clients externes, le quota quotidien, la réservation de crédit et le remboursement automatique en cas d’échec.

## Opérations volontairement non exposées

Les opérations suivantes ne sont pas encore disponibles via Michel :

- suppression de documents ;
- génération définitive de documents ;
- création de devis ou de factures ;
- paiements, crédits et annulations ;
- modifications administratives ;
- accès aux données d’un autre utilisateur.

Elles seront ajoutées séparément avec confirmation explicite, permissions métier, idempotence, audit et tests dédiés.

## Règles de développement

Toute nouvelle fonctionnalité doit :

- être ajoutée dans le module métier propriétaire ;
- exposer un contrat d’outil explicite ;
- ne jamais importer directement la base depuis une route ;
- valider les données côté serveur ;
- respecter l’identité et les droits de l’utilisateur ;
- ajouter des tests de sécurité et d’isolation ;
- mettre à jour ce document et le `README.md` en français.

## Vérification locale

```bash
npx tsc --noEmit
npx vitest run src/app/components/michelle-tools.test.tsx
npm run build
git diff --check
```

## Mémoire Mem0 et cloisonnement par organisation

La mémoire persistante de Michelle est séparée par organisation, application et utilisateur via des identifiants dédiés (`tenant:<tenantId>:app:<applicationId>:user:<userId>`), un `agent_id` (`michelle`) et des métadonnées (`tenant_id`, `application_id`, `conversation_id`, `type`).

Mem0 reste une mémoire conversationnelle ; les commandes, factures et statuts restent dans la base d'autorité (Turso).

Voir le schéma complet et les règles de sécurité : [`docs/architecture/mem0-tenant-isolation.md`](architecture/mem0-tenant-isolation.md).
