import { z } from "zod";
const id = z.string().regex(/^[A-Za-z0-9_-]+$/);
const int = z.number().int().min(0).max(1000000000);
export const policySchema = z.object({
  schemaVersion: z.literal(1), policyVersion: z.number().int().positive(),
  effectiveFrom: z.iso.datetime(), currency: z.literal("POINT"),
  rules: z.object({
    newUser: int, editAvatar: int, likePost: int, askSupportQuestion: int,
    correctSupportAnswer: int, skipQuiz: int, completeQuiz: z.literal(0),
    voteToBan: int, minimumBanVotes: z.number().int().min(5),
    initialBanHours: z.number().int().min(1), banDurationMultiplier: z.literal(2),
    maxBanHours: z.number().int().max(128).min(2), banVoteExpiryHours: z.number().int().max(24).min(1)
  }).strict()
}).strict().refine(p => p.rules.askSupportQuestion === p.rules.correctSupportAnswer &&
  p.rules.initialBanHours <= p.rules.maxBanHours, "Invalid escrow or ban duration");
const question = z.object({
  id, type: z.literal("multiple_choice"), question: z.string().min(1),
  options: z.array(z.object({id,text:z.string().min(1)}).strict()).min(2).max(6),
  correctAnswer: id, explanation: z.string().min(1)
}).strict().refine(q => new Set(q.options.map(o=>o.id)).size === q.options.length &&
  q.options.some(o=>o.id===q.correctAnswer), "Invalid answer options");
export const quizSchema = z.object({
  schemaVersion:z.literal(1),quizId:id,version:z.number().int().positive(),
  country:z.string().regex(/^[A-Z]{2}$/),
  educationLevel:z.enum(["kindergarten","primary","secondary","university"]),
  grade:z.string().regex(/^[a-z0-9-]+$/),subject:z.string().regex(/^[a-z0-9-]+$/),
  language:z.string().regex(/^[a-z]{2}(?:-[A-Z]{2})?$/),
  ageRange:z.object({min:z.number().int().min(3),max:z.number().int().max(120)}).refine(a=>a.min<=a.max),
  title:z.string().min(1),mode:z.literal("practice"),rewardPoints:z.literal(0),
  questions:z.array(question).min(1).max(500)
}).strict().refine(q=>new Set(q.questions.map(x=>x.id)).size===q.questions.length,"Duplicate question IDs");
export const quizPath=q=>`v1/quizzes/${q.country}/${q.educationLevel}/${q.grade}/${q.subject}/${q.language}/v${q.version}.json`;
