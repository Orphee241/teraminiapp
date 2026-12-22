export type LetterTemplateId = 'motivation' | 'job-application' | 'internship-application' | 'complaint'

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
 * Référence : docs/reference/teradoc-lettre-modele-officiel.json. Les quatre modèles ci-dessous
 * sont les lettres réellement générées et validées par le chef (22/12/2026), reprises telles
 * quelles : expéditeur, destinataire, ligne lieu et date, objet, corps (paragraphes en retrait)
 * et signature. Toute la mise en page est produite par src/modules/teradoc/server/render-letter.ts.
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
  }, 
  {
    id: 'job-application',
    name: "Demande d’emploi",
    description: "Demande d’emploi prête à relire et imprimer.",
    hint: "Précisez le type de contrat et la disponibilité.",
    subject: "Demande d'emploi",
    sender: "NZIENGUI AKOUMBOU \nGlen Orphée \nEssassa \n077187894\nnzienguiakoubou@gmail.com",
    recipient: "A Monsieur le Directeur Général de la Fonction Publique ",
    placeDate: "Ntoum le 22/12/2026",
    signatureName: "Glen Orphée NZIENGUI AKOUMBOU ",
    body: "      Monsieur,\nJe me permets de vous soumettre ma candidature au poste proposé au sein du ministère du Budget en tant que Développeur de solutions numériques, à compter de la date de disponibilité que vous souhaiteriez retenir.\n      Cette structure a particulièrement retenu mon attention pour son activité et son positionnement. Intégrer son équipe représenterait pour moi une opportunité concrète d'apporter mon appui sur les missions clés du poste tout en mettant à profit mes compétences sur le terrain.\n      Au cours de mon parcours, j'ai développé une bonne maîtrise des outils et compétences requis ainsi qu'un sens des responsabilités et du travail en équipe qui me permettent de m'adapter rapidement aux exigences de la fonction.\n      Je reste à votre entière disposition pour un entretien afin de vous présenter mon parcours et mes motivations. Je joins à ce courrier mon curriculum vitae.\n      Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.",
  }, 
  {
    id: 'internship-application',
    name: "Demande de stage",
    description: "Demande de stage avec les informations essentielles.",
    hint: "Indiquez la durée du stage et le cadre scolaire.",
    subject: "Demande de stage",
    sender: "Jean Luc DIPANDA \nEssassa\n077187894\njeanlucdipanda@gmail.com",
    recipient: "A Monsieur le Directeur Général de IBM Group ",
    placeDate: "Ntoum le 22/12/2026",
    signatureName: "Jean Luc DIPANDA ",
    body: "      Madame, Monsieur,\nActuellement en formation dans mon domaine de compétence, je me permets de vous soumettre ma candidature pour un stage au sein de votre équipe, à compter de la date que vous souhaiteriez retenir, pour la durée que vous jugerez utile.\n      Votre entreprise a particulièrement retenu mon attention pour son activité et son positionnement. Intégrer votre structure représenterait pour moi une opportunité concrète d'apporter mon appui sur les missions clés du stage tout en mettant à profit mes compétences sur le terrain.\n      Au cours de mon parcours, j'ai développé une bonne maîtrise des outils et compétences requis ainsi qu'un sens de l'organisation et de l'autonomie qui me permettent de m'adapter rapidement aux contraintes de la fonction.\n      Je reste à votre entière disposition pour un entretien afin de vous présenter mon parcours et mes motivations. Je joins à ce courrier mon curriculum vitae ainsi que la convention de stage de mon établissement.\n      Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.",
  }, 
  {
    id: 'complaint',
    name: "Lettre de plainte",
    description: "Modèle de plainte à adapter à votre situation.",
    hint: "Relisez attentivement les faits, dates et références cités.",
    subject: "Plainte concernant la situation décrite",
    sender: "DIPANDA \nJean Luc\n077665577\nEssassa\njeanlucdipanda@glail.com",
    recipient: "A Monsieur le Commandant de la brigade de Ntoum ",
    placeDate: "Ntoum le 22/12/2026",
    signatureName: "Jean Luc DIPANDA ",
    body: "      Madame, Monsieur,\n      Par la présente, je souhaite porter à votre connaissance un désagrément survenu à la date précisée dans les faits exposés ci-après.\n      Malgré mes démarches, la situation n'a pas été résolue. C'est pourquoi je vous demande de bien vouloir prendre la mesure nécessaire, qu'il s'agisse d'un remboursement, d'une réparation ou d'une autre solution adaptée à la situation.\n      En vous remerciant de votre compréhension, je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.",
  }
]


export const LETTER_SIGNATURE_PLACEHOLDER = PLACEHOLDER_NAME

export function findLetterTemplate(id: string | undefined | null) {
  return LETTER_TEMPLATES.find(template => template.id === id) || null
}
