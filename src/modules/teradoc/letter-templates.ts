export type LetterTemplateId = 'motivation' | 'job-application' | 'internship-application' | 'complaint'

export type LetterTemplate = {
  id: LetterTemplateId
  name: string
  description: string
  /** Objet prérempli (modifiable) */
  subject: string
  /** Corps prérempli (modifiable) */
  body: string
  /** Petit conseil affiché dans l'éditeur */
  hint: string
}

const today = () => new Intl.DateTimeFormat('fr-FR', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date())

const signature = `\n\n[Votre prénom et nom]\n[Votre adresse]\n[Téléphone] · [Email]`

export const LETTER_TEMPLATES: readonly LetterTemplate[] = [
  {
    id: 'motivation',
    name: 'Lettre de motivation',
    description: 'Candidature spontanée ou en réponse à une offre.',
    subject: "Candidature au poste de [intitulé du poste]",
    hint: 'Personnalisez l’entreprise et le poste visé pour sortir du modèle.',
    body: `${today()}\n\nÀ l’attention de [Madame, Monsieur],\n\nMadame, Monsieur,\n\nActuellement à la recherche de nouvelles opportunités professionnelles, je me permets de vous adresser ma candidature au poste de [intitulé du poste] au sein de [nom de l’entreprise].\n\nMon parcours professionnel m’a permis de développer des compétences solides en [compétence clé 1] et [compétence clé 2]. Rigoureux(se), autonome et motivé(e), je suis convaincu(e) de pouvoir contribuer pleinement à vos activités et à vos objectifs.\n\nJe reste à votre disposition pour un entretien et vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.${signature}`,
  },
  {
    id: 'job-application',
    name: 'Demande d’emploi',
    description: 'Demande d’emploi prête à relire et imprimer.',
    subject: "Demande d’emploi — [intitulé du poste]",
    hint: 'Précisez le type de contrat et la disponibilité.',
    body: `${today()}\n\nÀ l’attention de [Madame, Monsieur],\n\nMadame, Monsieur,\n\nJe souhaite vivement intégrer [nom de l’entreprise] en qualité de [intitulé du poste]. Mes expériences précédentes m’ont apporté le sens des responsabilités, de l’organisation et du travail en équipe.\n\nDisponible(e) à compter du [date de disponibilité], je serais honoré(e) de mettre mes compétences au service de votre structure.\n\nDans l’attente de votre réponse, je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.${signature}`,
  },
  {
    id: 'internship-application',
    name: 'Demande de stage',
    description: 'Demande de stage avec les informations essentielles.',
    subject: "Demande de stage — [intitulé du stage]",
    hint: 'Indiquez la durée du stage et le cadre scolaire.',
    body: `${today()}\n\nÀ l’attention de [Madame, Monsieur],\n\nMadame, Monsieur,\n\nDans le cadre de ma formation en [intitulé de la formation] à [nom de l’établissement], je recherche un stage de [durée] à compter du [date de début].\n\nJe suis particulièrement attiré(e) par [nom de l’entreprise] pour la qualité de ses activités et je souhaite enrichir mon parcours par une expérience pratique en [domaine].\n\nJe vous remercie de l’attention portée à ma demande et vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.${signature}`,
  },
  {
    id: 'complaint',
    name: 'Lettre de plainte',
    description: 'Modèle de plainte à adapter à votre situation.',
    subject: "Objet : plainte concernant [situation]",
    hint: 'Relisez attentivement les faits, dates et références cités.',
    body: `${today()}\n\nÀ l’attention de [Madame, Monsieur],\n\nMadame, Monsieur,\n\nPar la présente, je souhaite porter à votre connaissance un désagrément survenu le [date] concernant [description précise de la situation].\n\nMalgré mes démarches, la situation n’a pas été résolue. C’est pourquoi je vous demande de bien vouloir [solution attendue : remboursement, réparation, réponse écrite…] dans un délai raisonnable.\n\nEn vous remerciant de votre compréhension, je vous prie d’agréer, Madame, Monsieur, l’expression de mes salutations distinguées.${signature}`,
  },
]

export function findLetterTemplate(id: string | undefined | null) {
  return LETTER_TEMPLATES.find(template => template.id === id) || null
}
