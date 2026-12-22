export type LetterTemplateId = 'motivation' | 'job-application' | 'internship-application' | 'complaint'

export type LetterTemplate = {
  id: LetterTemplateId
  name: string
  description: string
  /** Objet prérempli (modifiable) */
  subject: string
  /** Corps prérempli (modifiable). **gras** et *italique* acceptés. */
  body: string
  /** Petit conseil affiché dans l'éditeur */
  hint: string
}

const PLACEHOLDER_NAME = 'Nom et prénom'

/**
 * MODÈLE OFFICIEL TERADOC — Lettres
 *
 * Référence : docs/reference/teradoc-lettre-modele-officiel.json (+ PDF) — lettre validée par
 * le chef (Demande d’emploi, 22/12/2026). Toutes les lettres (motivation, emploi, stage, plainte)
 * partagent exactement cette architecture ; seul le texte change :
 *   1. Expéditeur en haut à gauche (nom, prénom, adresse, téléphone, e-mail — une ligne par élément)
 *   2. Ligne « lieu et date » en haut à droite, alignée sur la même ligne de base que l’expéditeur
 *   3. Destinataire en dessous à droite : « A » aligné sur le début de la ligne lieu/date, puis
 *      « Monsieur le Directeur … » / « Fonction Publique » en lignes alignées à 327,6 pt
 *   4. Objet : à gauche (« Objet : … » préfixé automatiquement)
 *   5. Corps : chaque paragraphe commence par un retrait (5 espaces) puis les lignes reviennent
 *      à la marge gauche ; une ligne vide sépare les paragraphes
 *   6. Signature : nom complet en bas à droite, aligné à droite
 *
 * Les valeurs ci-dessous sont les textes par défaut (modifiables dans l’éditeur) ; la mise en page
 * est produite par src/modules/teradoc/server/render-letter.ts.
 */
export const LETTER_OFFICIAL_MODEL = {
  reference: 'docs/reference/teradoc-lettre-modele-officiel.json',
  leading: 16.15,
  fontSize: 13,
  margins: 70.8,
  senderPlaceholder: 'NOM Prénom\nAdresse\nTéléphone\nemail@exemple.com',
  recipientPlaceholder: 'A Monsieur le Directeur Général\nNom de l’organisme\nAdresse',
  paragraphIndent: '      ',
} as const

export const LETTER_TEMPLATES: readonly LetterTemplate[] = [
  {
    id: 'motivation',
    name: 'Lettre de motivation',
    description: 'Candidature spontanée ou en réponse à une offre.',
    subject: "Candidature au poste proposé",
    hint: 'Personnalisez l’entreprise et le poste visé pour sortir du modèle.',
    body: `      Madame, Monsieur,
      Actuellement en formation dans mon domaine de compétence, je me permets de vous soumettre ma candidature au poste proposé au sein de votre équipe, à compter de la date que vous souhaiteriez retenir.
      Votre entreprise a particulièrement retenu mon attention pour son activité et son positionnement. Intégrer votre structure représenterait pour moi une opportunité concrète d'apporter mon appui sur les missions clés du poste tout en mettant à profit mes compétences sur le terrain.
      Au cours de mon parcours, j'ai développé une bonne maîtrise des outils et compétences requis ainsi qu'un sens de l'organisation et de l'autonomie qui me permettent de m'adapter rapidement aux contraintes de la fonction.
      Je reste à votre entière disposition pour un entretien afin de vous présenter mon parcours et mes motivations. Je joins à ce courrier mon curriculum vitae.
      Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.`,
  },
  {
    id: 'job-application',
    name: 'Demande d’emploi',
    description: 'Demande d’emploi prête à relire et imprimer.',
    subject: "Demande d'emploi",
    hint: 'Précisez le type de contrat et la disponibilité.',
    body: `      Monsieur,
Je me permets de vous soumettre ma candidature au poste proposé au sein du ministère du Budget en tant que Développeur de solutions numériques, à compter de la date de disponibilité que vous souhaiteriez retenir.
      Cette structure a particulièrement retenu mon attention pour son activité et son positionnement. Intégrer son équipe représenterait pour moi une opportunité concrète d'apporter mon appui sur les missions clés du poste tout en mettant à profit mes compétences sur le terrain.
      Au cours de mon parcours, j'ai développé une bonne maîtrise des outils et compétences requis ainsi qu'un sens des responsabilités et du travail en équipe qui me permettent de m'adapter rapidement aux exigences de la fonction.
      Je reste à votre entière disposition pour un entretien afin de vous présenter mon parcours et mes motivations. Je joins à ce courrier mon curriculum vitae.
      Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.`,
  },
  {
    id: 'internship-application',
    name: 'Demande de stage',
    description: 'Demande de stage avec les informations essentielles.',
    subject: "Demande de stage",
    hint: 'Indiquez la durée du stage et le cadre scolaire.',
    body: `      Madame, Monsieur,
Actuellement en formation dans mon domaine de compétence, je me permets de vous soumettre ma candidature pour un stage au sein de votre équipe, à compter de la date que vous souhaiteriez retenir, pour la durée que vous jugerez utile.
      Votre entreprise a particulièrement retenu mon attention pour son activité et son positionnement. Intégrer votre structure représenterait pour moi une opportunité concrète d'apporter mon appui sur les missions clés du stage tout en mettant à profit mes compétences sur le terrain.
      Au cours de mon parcours, j'ai développé une bonne maîtrise des outils et compétences requis ainsi qu'un sens de l'organisation et de l'autonomie qui me permettent de m'adapter rapidement aux contraintes de la fonction.
      Je reste à votre entière disposition pour un entretien afin de vous présenter mon parcours et mes motivations. Je joins à ce courrier mon curriculum vitae ainsi que la convention de stage de mon établissement.
      Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.`,
  },
  {
    id: 'complaint',
    name: 'Lettre de plainte',
    description: 'Modèle de plainte à adapter à votre situation.',
    subject: "Plainte concernant la situation décrite",
    hint: 'Relisez attentivement les faits, dates et références cités.',
    body: `      Madame, Monsieur,
      Par la présente, je souhaite porter à votre connaissance un désagrément survenu à la date précisée dans les faits exposés ci-après.
      Malgré mes démarches, la situation n'a pas été résolue. C'est pourquoi je vous demande de bien vouloir prendre la mesure nécessaire, qu'il s'agisse d'un remboursement, d'une réparation ou d'une autre solution adaptée à la situation.
      En vous remerciant de votre compréhension, je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.`,
  },
]

export const LETTER_SIGNATURE_PLACEHOLDER = PLACEHOLDER_NAME

export function findLetterTemplate(id: string | undefined | null) {
  return LETTER_TEMPLATES.find(template => template.id === id) || null
}
