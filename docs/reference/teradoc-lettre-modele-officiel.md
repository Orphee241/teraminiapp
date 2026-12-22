# Modèle officiel de lettre Teradoc (référence)

Lettre validée par le chef le 22/12/2026 (Demande d’emploi, 1 page A4).
Fichiers de référence :

- `teradoc-lettre-modele-officiel.json` — contenu exact saisi (payload enregistré).
- `teradoc-lettre-modele-officiel.pdf` — rendu PDF officiel produit par `renderLetterPdf`.

## Architecture (identique pour tous les modèles de lettres)

1. **Expéditeur** en haut à gauche (une ligne par élément : nom, prénom, adresse, téléphone, e-mail).
   L’e-mail (dernière ligne) est souligné.
2. **Ligne « lieu et date »** en haut à droite, même ligne de base que la première ligne de l’expéditeur
   (texte libre, ex. `le 22/12/2026` ou `Ntoum le 22/12/2026`).
3. **Destinataire** en dessous à droite : le « A » est aligné horizontalement sur le **début** de la
   ligne lieu et date ; les lignes suivantes (« Monsieur le Directeur Général … », « Fonction Publique »)
   sont alignées à x = 327,6 pt.
4. **Objet** à gauche, préfixé une seule fois par `Objet : `.
5. **Corps** : chaque paragraphe commence par le retrait officiel (6 espaces) puis revient à la marge
   gauche ; l’interligne est 16,15 pt.
6. **Signature** : nom complet en bas à droite, à la casse saisie (aucune majuscule forcée).

## Géométrie

- Page A4 : 595,32 × 841,92 pt
- Marges : 70,8 pt ; largeur utile : 453,72 pt
- Police : Tinos (Times) 13 pt ; interligne 16,15 pt
- Haut de page util : y = 759 pt ; bas : y = 70 pt
- Début du bloc destinataire : x = 327,6 pt ; début du « A » : x du début de la ligne lieu/date

## Modèles concernés

`motivation`, `job-application`, `internship-application`, `complaint`
(voir `src/modules/teradoc/letter-templates.ts`, constante `LETTER_OFFICIAL_MODEL`).
