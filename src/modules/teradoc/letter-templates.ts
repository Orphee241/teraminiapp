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

const PLACEHOLDER_NAME = '[Nom & Prénom (+ signature si possible)]'

export const LETTER_TEMPLATES: readonly LetterTemplate[] = [
  {
    id: 'motivation',
    name: 'Lettre de motivation',
    description: 'Candidature spontanée ou en réponse à une offre.',
    subject: 'Candidature au poste de [intitulé du poste]',
    hint: 'Personnalisez l’entreprise et le poste visé pour sortir du modèle.',
    body: `Madame, Monsieur,

Actuellement [étudiant(e) en niveau/filière à établissement / en démarche de perfectionnement professionnel], je me permets de vous soumettre ma candidature au poste de *[intitulé du poste]* au sein de votre équipe à compter du *[date de début]*.

Votre entreprise a particulièrement retenu mon attention pour **[élément concret : activité, projet, positionnement]**. Intégrer *[Nom de l'entreprise]* représenterait pour moi une opportunité concrète d'apporter mon appui sur **[2 ou 3 missions clés : ex. développement web, administration système, production audiovisuelle, gestion/comptabilité]** tout en renforçant mes compétences sur le terrain.

Au cours de mon parcours, j'ai développé une bonne maîtrise de *[outils, langages ou compétences principales]* ainsi qu'un sens de l'organisation et de l'autonomie qui me permettent de m'adapter rapidement aux contraintes de production et aux délais.

Je reste à votre entière disposition pour un entretien afin de vous présenter mon parcours et mes motivations. Je joins à ce courrier mon curriculum vitae.

Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.`,
  },
  {
    id: 'job-application',
    name: 'Demande d’emploi',
    description: 'Demande d’emploi prête à relire et imprimer.',
    subject: "Demande d'emploi",
    hint: 'Précisez le type de contrat et la disponibilité.',
    body: `Madame, Monsieur,

Je me permets de vous soumettre ma candidature au poste de *[intitulé du poste]* au sein de votre entreprise à compter du *[date de disponibilité]*.

Votre structure a particulièrement retenu mon attention pour **[élément concret : activité, projet, positionnement]**. Intégrer *[Nom de l'entreprise]* représenterait pour moi une opportunité concrète d'apporter mon appui sur **[2 ou 3 missions clés]** tout en mettant à profit mes compétences sur le terrain.

Au cours de mon parcours, j'ai développé une bonne maîtrise de *[outils, compétences principales]* ainsi qu'un sens des responsabilités et du travail en équipe qui me permettent de m'adapter rapidement aux exigences de la fonction.

Je reste à votre entière disposition pour un entretien afin de vous présenter mon parcours et mes motivations. Je joins à ce courrier mon curriculum vitae.

Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.`,
  },
  {
    id: 'internship-application',
    name: 'Demande de stage',
    description: 'Demande de stage avec les informations essentielles.',
    subject: 'Demande de stage',
    hint: 'Indiquez la durée du stage et le cadre scolaire.',
    body: `Madame, Monsieur,

Actuellement [étudiant(e) en niveau/filière à établissement / en démarche de perfectionnement professionnel], je me permets de vous soumettre ma candidature pour un stage au sein de votre équipe à compter du *[date de début]*, pour une durée de *[durée, ex. : 3 mois]*.

Votre entreprise a particulièrement retenu mon attention pour **[élément concret : activité, projet, positionnement]**. Intégrer *[Nom de l'entreprise]* représenterait pour moi une opportunité concrète d'apporter mon appui sur **[2 ou 3 missions clés : ex. développement web, administration système, production audiovisuelle, gestion/comptabilité]** tout en renforçant mes compétences sur le terrain.

Au cours de mon parcours, j'ai développé une bonne maîtrise de *[outils, langages ou compétences principales]* ainsi qu'un sens de l'organisation et de l'autonomie qui me permettent de m'adapter rapidement aux contraintes de production et aux délais.

Je reste à votre entière disposition pour un entretien afin de vous présenter mon parcours et mes motivations. Je joins à ce courrier mon curriculum vitae (ainsi que la convention de stage de mon établissement, le cas échéant).

Je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.`,
  },
  {
    id: 'complaint',
    name: 'Lettre de plainte',
    description: 'Modèle de plainte à adapter à votre situation.',
    subject: 'Plainte concernant [situation]',
    hint: 'Relisez attentivement les faits, dates et références cités.',
    body: `Madame, Monsieur,

Par la présente, je souhaite porter à votre connaissance un désagrément survenu le *[date]* concernant **[description précise de la situation]**.

Malgré mes démarches, la situation n'a pas été résolue. C'est pourquoi je vous demande de bien vouloir *[solution attendue : remboursement, réparation, réponse écrite…]* dans un délai raisonnable.

En vous remerciant de votre compréhension, je vous prie d'agréer, Madame, Monsieur, l'expression de mes salutations distinguées.`,
  },
]

export const LETTER_SIGNATURE_PLACEHOLDER = PLACEHOLDER_NAME

export function findLetterTemplate(id: string | undefined | null) {
  return LETTER_TEMPLATES.find(template => template.id === id) || null
}
