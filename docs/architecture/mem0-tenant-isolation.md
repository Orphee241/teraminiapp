# Schéma d'isolation Mem0 pour Michelle API

## Objectif

Michelle (API IA de Terainterface) est intégrée dans les applications développées par
Terainterface. Chaque client (organisation) doit avoir sa propre mémoire : les
préférences, demandes et le contexte d'un client ne doivent jamais être visibles
par un autre client.

## Principe

Mem0 reste une **mémoire conversationnelle**. Il n'est pas la source d'autorité des
données métier :

- **Turso** = source d'autorité (commandes, devis, factures, comptes, statuts, droits).
- **Mem0** = résumés, préférences, contexte utile à Michelle.

Toute réponse de Michelle portant sur une donnée métier doit venir de Turso ou des
outils applicatifs, jamais de Mem0 seul.

## Identifiants d'isolation

Chaque appel à Mem0 est scopé par 3 champs obligatoires :

| Champ | Valeur | Rôle |
| --- | --- | --- |
| `user_id` | `tenant:<tenantId>:app:<applicationId>:user:<userId>` | cloisonnement par client, application et utilisateur |
| `agent_id` | `michelle` | agent IA qui possède la mémoire |
| `metadata` | `{ tenant_id, application_id, conversation_id, type }` | filtres et traçabilité |

Le préfixe `tenant:` dans `user_id` garantit qu'une recherche ne peut pas traverser
les organisations. Un client ne peut donc jamais lire la mémoire d'un autre.

Un espace `global_terainterface` est autorisé en **lecture seule** pour les règles
publiques Terainterface. Aucune écriture client ne doit y être effectuée.

## Opérations

### Ajout

```http
POST /memories
X-API-Key: <MEM0_API_KEY>
Content-Type: application/json

{
  "messages": [
    { "role": "user", "content": "..." },
    { "role": "assistant", "content": "..." }
  ],
  "user_id": "tenant:10:app:1:user:42",
  "agent_id": "michelle",
  "metadata": {
    "tenant_id": "10",
    "application_id": "1",
    "conversation_id": "<id>",
    "type": "conversation"
  }
}
```

### Recherche

```http
POST /search
X-API-Key: <MEM0_API_KEY>
Content-Type: application/json

{
  "query": "...",
  "filters": {
    "user_id": "tenant:10:app:1:user:42",
    "agent_id": "michelle",
    "tenant_id": "10"
  },
  "top_k": 5
}
```

### Règles impératives

1. **Toujours** inclure `user_id` (ou `agent_id`/`run_id`) dans `filters`.
   Une recherche sans ces champs renvoie actuellement une erreur 502 côté serveur
   Mem0 ; c'est aussi une faille logique si on l'oublie.
2. Ne jamais accepter un `tenant_id`, `user_id` ou `organisation` fourni librement
   par le navigateur : ces valeurs sont dérivées de l'authentification serveur.
3. Ne jamais stocker de secrets (clés, tokens, mots de passe) dans Mem0.
4. Les valeurs `[redacted]` ne doivent jamais être réécrites via `POST /configure` :
   relire la config masquée puis la renvoyer écrase les vrais secrets.
5. Filtrer/mettre en forme les messages avant stockage (longueur max, secrets
   masqués).

## Vérification

- Test réel : deux organisations avec des mémoires similaires → une recherche
  filtrée par `user_id` ne renvoie que les mémoires de l'organisation demandée.
- Filtre combiné `user_id + metadata tenant_id` : OK.
- Filtre sans `user_id`/`agent_id`/`run_id` : erreur 502 (à toujours éviter).

## Implémentation Michelle API

- Module : `src/memory.js` (clé `tenant:<tenantId>:app:<applicationId>:user:<userId>`).
- La recherche interroge uniquement le scope du client + le scope public
  `global_terainterface`.
- L'enregistrement écrit le scope du client avec les métadonnées `tenant_id`,
  `application_id`, `conversation_id`, `type`.

## Sources

- OpenAPI Mem0 : `GET /configure`, `POST /configure`, `/memories`, `/search`.
- Testé le 17 décembre 2026 sur `https://mem0.terainterface.com`.
