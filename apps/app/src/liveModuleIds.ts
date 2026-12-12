export const learnModules=['Quiz','Courses','Materials','Assignments','Grades','Research'] as const;
export type LearnModule=typeof learnModules[number];
export const meModules=['FamilyControls','Security','Support'] as const;
export type MeModule=typeof meModules[number];
export const awardModules=['Rewards','Certificates','Portfolio','Career'] as const;
export type AwardModule=typeof awardModules[number];
