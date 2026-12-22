export type LetterTemplateId = 'motivation'

export type LetterTemplate = {
  id: LetterTemplateId
  name: string
  description: string
  /** Objet prérempli (modifiable) */
  subject: string
  /** Expéditeur prérempli : nom, adresse, téléphone, e-mail (une ligne par élément, modifiable) */
  sender: string
  /** Destinataire prérempli : « A … » (modifiable) */
  recipient: string
  /** Ligne « lieu et date » préremplie (modifiable) */
  placeDate: string
  /** Nom de signature prérempli, à la casse saisie (modifiable) */
  signatureName: string
  /** Corps prérempli (modifiable). **gras** et *italique* acceptés. */
  body: string
  /** Petit conseil affiché dans l'éditeur */
  hint: string
}

const PLACEHOLDER_NAME = 'Nom et prénom'

/**
 * MODÈLE OFFICIEL TERADOC — Lettres
 *
 * Un seul modèle : la lettre de motivation enregistrée et validée par le chef (22/12/2026),
 * reprise telle quelle (expéditeur, destinataire, ligne lieu et date, objet, corps et signature).
 * Les anciens modèles (emploi, stage, plainte) ont été supprimés : toutes ces lettres sont des
 * lettres de motivation. La mise en page est produite par src/modules/teradoc/server/render-letter.ts.
 */
export const LETTER_TEMPLATES: readonly LetterTemplate[] = [
  {
    id: 'motivation',
    name: "Lettre de motivation",
    description: "Candidature spontanée ou en réponse à une offre.",
    hint: "Personnalisez l’entreprise et le poste visé pour sortir du modèle.",
    subject: "Candidature au poste proposé",
    sender: "Jean Luc\nDIPANDA \nEssassa \n077187894jeanlucdipanda@gmail.com",
    recipient: "A Monsieur le Ministre de la Digitalisation, de l’innovation et de l’économie numérique ",
    placeDate: "Ntoum le 22/12/2026",
    signatureName: "Jean Luc DIPANDA ",
    body: "      Madame, Monsieur,\n      Actuellement en formation dans mon domaine de compétence, je me permets de vous soumettre ma candidature au poste proposé au sein de votre équipe, à compter de la date que vous souhaiteriez retenir.\n      Votre entreprise a particulièrement retenu mon attention pour son activité et son positionnement. Intégrer votre structure représenterait pour moi une opportunité concrète d'apporter mon appui sur les missions clés du poste tout en mettant à profit mes compétences sur le terrain.\n      Au cours de mon parcours, j'ai développé une bonne maîtrise des outils et compétences requis ainsi qu'un sens de l'organisation et de l'autonomie qui me permettent de m'adapter rapidement aux contraintes de la fonction.\n      Je reste à votre entière disposition pour un entretien afin de vous présenter mon parcours et mes motivations. Je joins à ce courrier mon curriculum vitae.\n      Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.",
  }
]


export const LETTER_SIGNATURE_PLACEHOLDER = PLACEHOLDER_NAME

export function findLetterTemplate(id: string | undefined | null) {
  const normalized = normalizeLetterTemplateId(id)
  return normalized ? LETTER_TEMPLATES.find(template => template.id === normalized) || null : null
}

// Les documents déjà enregistrés avec un ancien identifiant de modèle restent lisibles et
// modifiables : ils sont tous rattachés désormais à l'unique modèle « Lettre de motivation ».
const LEGACY_TEMPLATE_IDS = ['job-application', 'internship-application', 'complaint']

export function normalizeLetterTemplateId(id: string | undefined | null): LetterTemplateId | null {
  if (id === 'motivation') return 'motivation'
  if (typeof id === 'string' && LEGACY_TEMPLATE_IDS.includes(id)) return 'motivation'
  return null
}
